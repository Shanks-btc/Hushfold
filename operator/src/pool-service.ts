/**
 * Pool service: turns invoice payments into confidential payouts, for every
 * asset of the deployment (USDC, EURC, XLM: one inbox and one confidential
 * token each, one pool account registered on all of them).
 *
 * A business creates an invoice here, in one asset, and shares the pay link.
 * The payer either
 *   - pays the asset's inbox with `pay_invoice` (or, for USDC, sends from
 *     another chain with the invoice id as the CCTP payload): the inbox
 *     deposits into the pool's confidential balance and emits
 *     `InvoicePaid(invoice, amount, fee)`, which names no business; or
 *   - pays from their own confidential balance with a confidential transfer
 *     to the pool and tells this service which invoice it was for.
 * The service pays the business from the pool with a confidential transfer,
 * whose amount is hidden on chain.
 *
 *   POOL_SECRET=S... [REGISTRY_MANAGER_SECRET=S...] npm run pool   (HTTP on PORT, default 8787)
 *
 * API (JSON, CORS open for the web app):
 *   POST /invoices        {business: "G...", asset?: "USDC"|"EURC"|"XLM", amount?: "12.5", label?: "..."}
 *   GET  /invoices/:id    -> invoice without the business address
 *   POST /invoices/:id/paid-privately {txHash, signature}
 *        `signature` is the sender's SEP-53 signature (base64) over
 *        privatePaymentMessage(invoice, txHash), so nobody else can point
 *        someone's transfer at their own invoice. The amount is decrypted
 *        with the pool's viewing key.
 *   GET  /invoices?business=G...&ts=<unix seconds>&sig=<base64>
 *        All of a business's invoices; `sig` over invoiceListMessage(ts),
 *        at most 10 minutes old.
 *   POST /auditors        {point: "<128 hex>"} -> {auditorId}
 *        Registers a business's own auditor public key in the auditor
 *        registry under a new id (needs REGISTRY_MANAGER_SECRET).
 *   GET  /health
 *
 * Trust: the operator knows which business each invoice belongs to and holds
 * paid funds in the pool until the next payout round. See
 * docs/threat-model.md.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Contract, Keypair, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  CircuitProver,
  StateEngine,
  buildTransferWitness,
  disclosureNonce,
  hybridFetchEvents,
  sep53Payload,
  submitMerge,
  submitTransfer,
  type ChainClient,
  type ConfidentialEvent,
  type KeyPair,
  type TransferEvent,
} from "stellar-confidential-token-sdk";
import { JsonFileStore } from "stellar-confidential-token-sdk/state/json-store";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { amount as fmt, chainClient, confidentialKeys, loadDeployment, secretFromEnv, signerFor, type Asset } from "./lib.js";

type Status = "open" | "paid" | "paid_out" | "waiting_registration";
interface Invoice {
  id: string;
  asset: string;
  business: string;
  label?: string;
  /** Requested amount, informational. */
  amount?: string;
  createdAt: string;
  status: Status;
  paid?: { units: string; fee: string; ledger: number; tx: string; via: "inbox" | "private" };
  payout?: { tx: string; at: string };
}
interface Db {
  /** Per inbox: last ledger scanned and recent event ids. */
  cursors: Record<string, number>;
  seenEvents: string[];
  usedPrivateTx: string[];
  auditors: { id: number; point: string; at: string; tx: string }[];
  invoices: Record<string, Invoice>;
}

export function privatePaymentMessage(invoice: string, txHash: string): string {
  return `Private Inbox: my confidential transfer ${txHash} pays invoice ${invoice}`;
}
export function invoiceListMessage(ts: number): string {
  return `Private Inbox: list my invoices at ${ts}`;
}

const d = loadDeployment();
const kp = secretFromEnv("POOL_SECRET");
if (kp.publicKey() !== d.pool) throw new Error(`POOL_SECRET is for ${kp.publicKey()}, the deployment's pool is ${d.pool}`);
const manager = process.env.REGISTRY_MANAGER_SECRET ? Keypair.fromSecret(process.env.REGISTRY_MANAGER_SECRET) : null;
const PORT = Number(process.env.PORT ?? 8787);
const POLL_MS = Number(process.env.POLL_SECONDS ?? 10) * 1000;
const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const dbFile = path.join(dataDir, `pool-${d.network}.json`);
const db: Db = fs.existsSync(dbFile)
  ? JSON.parse(fs.readFileSync(dbFile, "utf8"))
  : { cursors: {}, seenEvents: [], usedPrivateTx: [], auditors: [], invoices: {} };
const save = () => fs.writeFileSync(dbFile, JSON.stringify(db, null, 1), { mode: 0o600 });

const server = new rpc.Server(d.rpcUrl);
const signer = signerFor(kp, d);
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
let prover: CircuitProver | undefined;

/** Everything the pool needs per asset. */
interface Rail {
  asset: Asset;
  client: ChainClient;
  keys: KeyPair;
  engine: StateEngine;
}
const rails = new Map<string, Rail>(
  d.assets.map((asset) => {
    const client = chainClient(d, asset);
    const keys = confidentialKeys(kp, asset.ctoken);
    const engine = new StateEngine({
      client,
      store: new JsonFileStore(path.join(dataDir, `pool-state-${d.network}-${asset.code}.json`)),
      keys,
      address: kp.publicKey(),
      fromLedger: asset.syncFromLedger,
    });
    return [asset.code, { asset, client, keys, engine }];
  }),
);

function verifySep53(account: string, message: string, signatureB64: string): boolean {
  const payload = sep53Payload(new TextEncoder().encode(message));
  try {
    return Keypair.fromPublicKey(account).verify(Buffer.from(payload), Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}

// ------------------------------------------------------------- watching ---

/** Reads new InvoicePaid events from one inbox and marks invoices paid. */
async function scan(rail: Rail): Promise<void> {
  const { asset } = rail;
  const latest = (await server.getLatestLedger()).sequence;
  // The RPC keeps about a week of events; never ask for older ledgers.
  const start = Math.max(db.cursors[asset.inbox] ?? asset.deployedAtLedger, latest - 17_000);
  let cursor: string | undefined;
  for (;;) {
    const filters = [{ type: "contract" as const, contractIds: [asset.inbox] }];
    const page = await server.getEvents(cursor ? { cursor, filters, limit: 200 } : { startLedger: start, filters, limit: 200 });
    for (const ev of page.events) {
      if (db.seenEvents.includes(ev.id)) continue;
      db.seenEvents.push(ev.id);
      if (scValToNative(ev.topic[0] as xdr.ScVal) !== "invoice_paid") continue;
      const id = Buffer.from(scValToNative(ev.topic[1] as xdr.ScVal) as Uint8Array).toString("hex");
      const body = scValToNative(ev.value as xdr.ScVal) as { amount: bigint; fee: bigint };
      const inv = db.invoices[id];
      if (!inv) {
        log(`${asset.code}: InvoicePaid for unknown invoice ${id.slice(0, 12)}… (${fmt(body.amount)}), left in the pool`);
        continue;
      }
      if (inv.asset !== asset.code) {
        log(`invoice ${id.slice(0, 12)}… is in ${inv.asset} but was paid in ${asset.code}; left in the pool for manual handling`);
        continue;
      }
      if (inv.status !== "open") continue;
      inv.status = "paid";
      inv.paid = { units: body.amount.toString(), fee: body.fee.toString(), ledger: ev.ledger, tx: ev.txHash, via: "inbox" };
      log(`invoice ${id.slice(0, 12)}… paid ${fmt(body.amount)} ${asset.code} (tx ${ev.txHash.slice(0, 12)}…)`);
    }
    db.cursors[asset.inbox] = Math.max(db.cursors[asset.inbox] ?? 0, page.latestLedger - 1);
    if (page.events.length < 200) break;
    cursor = page.cursor;
  }
  if (db.seenEvents.length > 5000) db.seenEvents = db.seenEvents.slice(-2000);
  save();
}

/** Pays every paid invoice of one asset whose business is registered for it. */
async function payout(rail: Rail): Promise<void> {
  const { asset, client, keys, engine } = rail;
  const due = Object.values(db.invoices).filter(
    (i) => i.asset === asset.code && (i.status === "paid" || i.status === "waiting_registration"),
  );
  if (due.length === 0) return;
  const state = await engine.sync();
  if (state.receiving.v > 0n) {
    const m = await submitMerge(client, signer, kp.publicKey());
    log(`${asset.code}: merged ${fmt(state.receiving.v)} into the pool's spendable balance (tx ${m.hash.slice(0, 12)}…)`);
    await engine.sync();
  }
  const me = await client.confidentialBalance(kp.publicKey());
  const kAudS = await client.auditorKey(me!.auditorId);
  for (const inv of due) {
    const recipient = await client.confidentialBalance(inv.business);
    if (!recipient) {
      if (inv.status !== "waiting_registration") log(`invoice ${inv.id.slice(0, 12)}…: business not registered for ${asset.code} yet, waiting`);
      inv.status = "waiting_registration";
      continue;
    }
    const units = BigInt(inv.paid!.units);
    const { v, r } = await engine.spendableForProof();
    if (v < units) {
      log(`${asset.code}: pool spendable ${fmt(v)} < ${fmt(units)}, retrying next round`);
      break;
    }
    const kAudR = await client.auditorKey(recipient.auditorId);
    const w = buildTransferWitness({ keys, v, r, amount: units, pvkB: recipient.viewingPublicKey, kAudR, kAudS });
    prover ??= new CircuitProver(loadCircuit("transfer"));
    const { proof } = await prover.prove(w.inputs);
    const t = await submitTransfer(client, signer, kp.publicKey(), inv.business, w, proof);
    await engine.setSpendable(w.next);
    inv.status = "paid_out";
    inv.payout = { tx: t.hash, at: new Date().toISOString() };
    log(`invoice ${inv.id.slice(0, 12)}… paid out confidentially in ${asset.code} (tx ${t.hash.slice(0, 12)}…)`);
    save();
  }
  save();
}

/**
 * Credits an invoice from a confidential transfer to the pool, in the
 * invoice's asset. The amount is decrypted with the pool's viewing key; the
 * pool keeps the inbox fee from it.
 */
async function creditPrivatePayment(inv: Invoice, txHash: string, signature: string): Promise<Invoice> {
  if (inv.status !== "open") throw new Error(`invoice is ${inv.status.replace("_", " ")}`);
  if (db.usedPrivateTx.includes(txHash)) throw new Error("that transfer already paid an invoice");
  const rail = rails.get(inv.asset);
  if (!rail) throw new Error(`unknown asset ${inv.asset}`);
  const tx = await server.getTransaction(txHash);
  if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error("transaction not found or not successful");
  const { events } = await hybridFetchEvents(rail.client, undefined, { fromLedger: tx.ledger });
  const ev = (events as ConfidentialEvent[]).find(
    (e): e is TransferEvent => e.type === "transfer" && e.txHash === txHash && e.to === d.pool,
  );
  if (!ev) throw new Error(`no confidential ${inv.asset} transfer to the pool in that transaction`);
  if (!verifySep53(ev.from, privatePaymentMessage(inv.id, txHash), signature)) {
    throw new Error("signature is not from the account that sent this transfer");
  }
  const units = rail.engine.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer;
  const fee = (units * BigInt(rail.asset.feeBps)) / 10_000n;
  db.usedPrivateTx.push(txHash);
  inv.status = "paid";
  inv.paid = { units: (units - fee).toString(), fee: fee.toString(), ledger: tx.ledger, tx: txHash, via: "private" };
  save();
  log(`invoice ${inv.id.slice(0, 12)}… paid privately (${fmt(units)} ${inv.asset}, tx ${txHash.slice(0, 12)}…)`);
  void tick();
  return inv;
}

// ------------------------------------------------------- auditor keys -----

const recentAuditorRegs: number[] = [];

async function registryHasId(id: number): Promise<boolean> {
  const source = await server.getAccount(manager!.publicKey());
  const tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: d.networkPassphrase })
    .addOperation(new Contract(d.auditorRegistry).call("get_key", nativeToScVal(id, { type: "u32" })))
    .setTimeout(30)
    .build();
  return !rpc.Api.isSimulationError(await server.simulateTransaction(tx));
}

/** Registers `pointHex` in the auditor registry under the next free id (from 100). */
async function registerAuditor(pointHex: string): Promise<{ auditorId: number; tx: string }> {
  if (!manager) throw new Error("this pool service is not set up to register auditor keys");
  const known = db.auditors.find((x) => x.point === pointHex);
  if (known) return { auditorId: known.id, tx: known.tx };
  const now = Date.now();
  while (recentAuditorRegs.length && now - recentAuditorRegs[0]! > 3_600_000) recentAuditorRegs.shift();
  if (recentAuditorRegs.length >= 20) throw new Error("too many auditor registrations this hour, try later");
  let id = Math.max(100, ...db.auditors.map((a) => a.id + 1));
  while (await registryHasId(id)) id++;
  const source = await server.getAccount(manager.publicKey());
  const tx = new TransactionBuilder(source, { fee: "1000", networkPassphrase: d.networkPassphrase })
    .addOperation(
      new Contract(d.auditorRegistry).call(
        "register_key",
        nativeToScVal(id, { type: "u32" }),
        nativeToScVal(Buffer.from(pointHex, "hex")),
        nativeToScVal(manager.publicKey(), { type: "address" }),
      ),
    )
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(manager);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error("the registry rejected the key");
  for (let i = 0; i < 40; i++) {
    const r = await server.getTransaction(sent.hash);
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      recentAuditorRegs.push(now);
      db.auditors.push({ id, point: pointHex, at: new Date().toISOString(), tx: sent.hash });
      save();
      log(`auditor key registered as id ${id} (tx ${sent.hash.slice(0, 12)}…)`);
      return { auditorId: id, tx: sent.hash };
    }
    if (r.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error("registry transaction failed (is the point on the curve?)");
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error("timed out registering the key");
}

// ------------------------------------------------------------------ loop ---

let busy = false;
async function tick(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    for (const rail of rails.values()) {
      try {
        await scan(rail);
        await payout(rail);
      } catch (e) {
        log(`${rail.asset.code} round failed:`, e instanceof Error ? e.message : e);
      }
    }
  } finally {
    busy = false;
  }
}

// ------------------------------------------------------------------- API ---

function publicView(inv: Invoice) {
  const { business: _business, ...rest } = inv;
  const a = rails.get(inv.asset)!.asset;
  return { ...rest, inbox: a.inbox, network: d.network };
}

function send(res: http.ServerResponse, code: number, body: unknown) {
  res.writeHead(code, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw new Error("body too large");
  }
  return raw ? JSON.parse(raw) : {};
}

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      if (req.method === "OPTIONS") return send(res, 204, {});
      if (req.method === "GET" && url.pathname === "/health") {
        return send(res, 200, { ok: true, pool: d.pool, assets: d.assets.map((a) => ({ code: a.code, inbox: a.inbox })), cursors: db.cursors });
      }
      if (req.method === "GET" && url.pathname === "/invoices") {
        const business = url.searchParams.get("business") ?? "";
        const ts = Number(url.searchParams.get("ts"));
        const sig = url.searchParams.get("sig") ?? "";
        if (!StrKey.isValidEd25519PublicKey(business)) return send(res, 400, { error: "business must be a G... address" });
        if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 600) return send(res, 400, { error: "ts must be within 10 minutes of now" });
        if (!verifySep53(business, invoiceListMessage(ts), sig)) return send(res, 401, { error: "bad signature" });
        const list = Object.values(db.invoices)
          .filter((i) => i.business === business)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return send(res, 200, list);
      }
      if (req.method === "POST" && url.pathname === "/auditors") {
        const body = await readJson(req);
        const point = String(body.point ?? "").toLowerCase();
        if (!/^[0-9a-f]{128}$/.test(point)) return send(res, 400, { error: "point must be 128 hex characters (x || y)" });
        return send(res, 201, await registerAuditor(point));
      }
      if (req.method === "POST" && url.pathname === "/invoices") {
        const body = await readJson(req);
        const business = String(body.business ?? "");
        if (!StrKey.isValidEd25519PublicKey(business)) return send(res, 400, { error: "business must be a G... address" });
        const asset = String(body.asset ?? "USDC").toUpperCase();
        if (!rails.has(asset)) return send(res, 400, { error: `asset must be one of ${[...rails.keys()].join(", ")}` });
        const amount = body.amount === undefined || body.amount === "" ? undefined : String(body.amount);
        if (amount !== undefined && !/^\d+(\.\d{1,7})?$/.test(amount)) return send(res, 400, { error: "bad amount" });
        const label = body.label === undefined ? undefined : String(body.label).slice(0, 80);
        const id = randomBytes(32).toString("hex");
        const inv: Invoice = { id, asset, business, amount, label, createdAt: new Date().toISOString(), status: "open" };
        db.invoices[id] = inv;
        save();
        log(`invoice ${id.slice(0, 12)}… created${amount ? ` for ${amount} ${asset}` : ` in ${asset}`}`);
        return send(res, 201, { ...publicView(inv), business });
      }
      const pp = url.pathname.match(/^\/invoices\/([0-9a-f]{64})\/paid-privately$/);
      if (req.method === "POST" && pp) {
        const inv = db.invoices[pp[1]!];
        if (!inv) return send(res, 404, { error: "no such invoice" });
        const body = await readJson(req);
        const txHash = String(body.txHash ?? "");
        if (!/^[0-9a-f]{64}$/.test(txHash)) return send(res, 400, { error: "txHash must be 64 hex characters" });
        return send(res, 200, publicView(await creditPrivatePayment(inv, txHash, String(body.signature ?? ""))));
      }
      const m = url.pathname.match(/^\/invoices\/([0-9a-f]{64})$/);
      if (req.method === "GET" && m) {
        const inv = db.invoices[m[1]!];
        return inv ? send(res, 200, publicView(inv)) : send(res, 404, { error: "no such invoice" });
      }
      send(res, 404, { error: "not found" });
    } catch (e) {
      send(res, 400, { error: e instanceof Error ? e.message : String(e) });
    }
  })
  .listen(PORT, () => log(`pool service on :${PORT}, pool ${d.pool}, assets ${d.assets.map((a) => `${a.code} ${a.inbox}`).join(", ")}`));

void tick();
setInterval(() => void tick(), POLL_MS);
