/**
 * The invoice service, run as Vercel functions. A port of the earlier
 * always-on pool service with one change: instead of polling the chain, it
 * acts when asked. The payer's app reports the transaction right after
 * paying, the business's invoice page asks again when it opens, and a daily
 * job catches anything left. Every check is the same: a payment counts only
 * if its event or transfer is on chain, a private payment only with its
 * sender's SEP-53 signature, and each transfer pays one invoice once.
 *
 * Trust: the operator knows which business each invoice belongs to and holds
 * paid funds in the pool until it pays out.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Contract, Keypair, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  ChainClient,
  CircuitProver,
  StateEngine,
  addressToField,
  bigintReplacer,
  buildTransferWitness,
  deriveKeys,
  deriveSk,
  disclosureNonce,
  hybridFetchEvents,
  keypairSigner,
  reviveState,
  sep53Payload,
  skSigningMessage,
  submitMerge,
  submitTransfer,
  type AccountState,
  type ConfidentialEvent,
  type KeyPair,
  type StateStore,
  type TransferEvent,
} from "stellar-confidential-token-sdk";
import transferCircuit from "stellar-confidential-token-sdk/circuits/transfer.json";
import { DEPLOYMENT as d, type Asset } from "@/lib/config";
import { getStore } from "./store";

export type Status = "open" | "paid" | "paid_out" | "waiting_registration";
export interface Invoice {
  id: string;
  asset: string;
  business: string;
  label?: string;
  amount?: string;
  createdAt: string;
  status: Status;
  paid?: { units: string; fee: string; ledger: number; tx: string; via: "inbox" | "private" };
  payout?: { tx: string; at: string };
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const privatePaymentMessage = (invoice: string, txHash: string) => `Hushfold: my confidential transfer ${txHash} pays invoice ${invoice}`;
export const invoiceListMessage = (ts: number) => `Hushfold: list my invoices at ${ts}`;

const fmt = (u: bigint) => {
  const s = (u % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${u / 10_000_000n}${s ? "." + s : ""}`;
};
const log = (...a: unknown[]) => console.log("[pool]", ...a);

function poolKeypair(): Keypair {
  const s = process.env.POOL_SECRET;
  if (!s) throw new HttpError(503, "the invoice service is not set up (POOL_SECRET missing)");
  const kp = Keypair.fromSecret(s);
  if (kp.publicKey() !== d.pool) throw new HttpError(503, "POOL_SECRET does not match the deployment's pool account");
  return kp;
}

function confidentialKeys(kp: Keypair, token: string): KeyPair {
  const rootSig = kp.sign(Buffer.from(sep53Payload(skSigningMessage(token, kp.publicKey()))));
  const { sk } = deriveSk(new Uint8Array(rootSig), token, kp.publicKey());
  return deriveKeys(sk, addressToField(token));
}

export function verifySep53(account: string, message: string, signatureB64: string): boolean {
  try {
    return Keypair.fromPublicKey(account).verify(Buffer.from(sep53Payload(new TextEncoder().encode(message))), Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}

/** The pool's confidential balance openings, kept in the store. Losing them would strand the pool's funds once events age out. */
class StoredState implements StateStore {
  constructor(private asset: string) {}
  async load(address: string): Promise<AccountState | null> {
    const raw = await getStore().get(`engine:${this.asset}:${address}`);
    return raw ? reviveState(JSON.parse(raw)) : null;
  }
  async save(state: AccountState): Promise<void> {
    await getStore().set(`engine:${this.asset}:${state.address}`, JSON.stringify(state, bigintReplacer));
  }
}

interface Rail {
  asset: Asset;
  client: ChainClient;
  keys: KeyPair;
  engine: StateEngine;
}
function rail(code: string): Rail {
  const asset = d.assets.find((a) => a.code === code);
  if (!asset) throw new HttpError(400, `asset must be one of ${d.assets.map((a) => a.code).join(", ")}`);
  const kp = poolKeypair();
  const client = new ChainClient({
    rpcUrl: d.rpcUrl,
    networkPassphrase: d.networkPassphrase,
    contracts: { token: asset.ctoken, verifier: d.verifier, auditor: d.auditorRegistry },
  } as never);
  const keys = confidentialKeys(kp, asset.ctoken);
  const engine = new StateEngine({ client, store: new StoredState(asset.code), keys, address: kp.publicKey(), fromLedger: asset.syncFromLedger });
  return { asset, client, keys, engine };
}

const server = () => new rpc.Server(d.rpcUrl);

// ------------------------------------------------------------- invoices ---

async function load(id: string): Promise<Invoice | null> {
  if (!/^[0-9a-f]{64}$/.test(id)) return null;
  const raw = await getStore().get(`inv:${id}`);
  return raw ? (JSON.parse(raw) as Invoice) : null;
}
async function put(inv: Invoice): Promise<void> {
  const s = getStore();
  await s.set(`inv:${inv.id}`, JSON.stringify(inv));
  if (inv.status === "paid" || inv.status === "waiting_registration") await s.sadd(`due:${inv.asset}`, inv.id);
  else await s.srem(`due:${inv.asset}`, inv.id);
}

export function publicView(inv: Invoice) {
  const { business: _business, ...rest } = inv;
  const a = d.assets.find((x) => x.code === inv.asset)!;
  return { ...rest, inbox: a.inbox, network: d.network };
}

export async function createInvoice(body: Record<string, unknown>) {
  const business = String(body.business ?? "");
  if (!StrKey.isValidEd25519PublicKey(business)) throw new HttpError(400, "business must be a G... address");
  const asset = String(body.asset ?? "USDC").toUpperCase();
  rail(asset);
  const amount = body.amount === undefined || body.amount === "" ? undefined : String(body.amount);
  if (amount !== undefined && !/^\d+(\.\d{1,7})?$/.test(amount)) throw new HttpError(400, "bad amount");
  const label = body.label === undefined ? undefined : String(body.label).slice(0, 80);
  const inv: Invoice = { id: randomBytes(32).toString("hex"), asset, business, amount, label, createdAt: new Date().toISOString(), status: "open" };
  await put(inv);
  await getStore().sadd(`biz:${business}`, inv.id);
  log(`invoice ${inv.id.slice(0, 12)}… created in ${asset}`);
  return { ...publicView(inv), business };
}

export async function getInvoice(id: string) {
  const inv = await load(id);
  if (!inv) throw new HttpError(404, "no such invoice");
  return publicView(inv);
}

export async function listInvoices(business: string, ts: number, sig: string) {
  if (!StrKey.isValidEd25519PublicKey(business)) throw new HttpError(400, "business must be a G... address");
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 600) throw new HttpError(400, "ts must be within 10 minutes of now");
  if (!verifySep53(business, invoiceListMessage(ts), sig)) throw new HttpError(401, "bad signature");
  const ids = await getStore().smembers(`biz:${business}`);
  const list = (await Promise.all(ids.map(load))).filter((x): x is Invoice => !!x);
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ------------------------------------------------- recognising payments ---

interface InvoicePaid {
  id: string;
  amount: bigint;
  fee: bigint;
  ledger: number;
  txHash: string;
}

/** InvoicePaid events from one inbox, starting at `startLedger`. */
async function invoiceEvents(asset: Asset, startLedger: number, onlyTx?: string): Promise<{ events: InvoicePaid[]; latest: number }> {
  const s = server();
  const latest = (await s.getLatestLedger()).sequence;
  const start = Math.max(startLedger, latest - 17_000);
  const out: InvoicePaid[] = [];
  let cursor: string | undefined;
  for (let pages = 0; pages < 20; pages++) {
    const filters = [{ type: "contract" as const, contractIds: [asset.inbox] }];
    const page = await s.getEvents(cursor ? { cursor, filters, limit: 200 } : { startLedger: start, filters, limit: 200 });
    for (const ev of page.events) {
      if (scValToNative(ev.topic[0] as xdr.ScVal) !== "invoice_paid") continue;
      if (onlyTx && ev.txHash !== onlyTx) continue;
      const body = scValToNative(ev.value as xdr.ScVal) as { amount: bigint; fee: bigint };
      out.push({ id: Buffer.from(scValToNative(ev.topic[1] as xdr.ScVal) as Uint8Array).toString("hex"), amount: body.amount, fee: body.fee, ledger: ev.ledger, txHash: ev.txHash });
    }
    if (onlyTx && out.length) break;
    if (page.events.length < 200) break;
    cursor = page.cursor;
  }
  return { events: out, latest };
}

async function applyPaid(inv: Invoice, ev: InvoicePaid, code: string): Promise<boolean> {
  if (inv.asset !== code) {
    log(`invoice ${inv.id.slice(0, 12)}… is in ${inv.asset} but was paid in ${code}; left in the pool`);
    return false;
  }
  if (inv.status !== "open") return false;
  // One InvoicePaid event pays one invoice once.
  if (!(await getStore().setNX(`usedtx:${ev.txHash}:${inv.id}`, "1"))) return false;
  inv.status = "paid";
  inv.paid = { units: ev.amount.toString(), fee: ev.fee.toString(), ledger: ev.ledger, tx: ev.txHash, via: "inbox" };
  await put(inv);
  log(`invoice ${inv.id.slice(0, 12)}… paid ${fmt(ev.amount)} ${code} (tx ${ev.txHash.slice(0, 12)}…)`);
  return true;
}

/** Marks an invoice paid from the inbox transaction that paid it. */
async function recognise(inv: Invoice, txHash?: string): Promise<void> {
  if (inv.status !== "open") return;
  const asset = d.assets.find((a) => a.code === inv.asset)!;
  if (txHash) {
    if (!/^[0-9a-f]{64}$/.test(txHash)) throw new HttpError(400, "txHash must be 64 hex characters");
    const tx = await server().getTransaction(txHash);
    if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new HttpError(400, "transaction not found or not successful");
    const { events } = await invoiceEvents(asset, tx.ledger, txHash);
    const ev = events.find((e) => e.id === inv.id);
    if (!ev) throw new HttpError(400, "that transaction did not pay this invoice");
    await applyPaid(inv, ev, asset.code);
    return;
  }
  const since = Number((await getStore().get(`cursor:${asset.inbox}`)) ?? asset.deployedAtLedger);
  const { events } = await invoiceEvents(asset, Math.max(since - 50, asset.deployedAtLedger));
  const ev = events.find((e) => e.id === inv.id);
  if (ev) await applyPaid(inv, ev, asset.code);
}

/** Credits an invoice from a confidential transfer to the pool, signed by its sender. */
export async function payPrivately(id: string, body: Record<string, unknown>) {
  const inv = await load(id);
  if (!inv) throw new HttpError(404, "no such invoice");
  const txHash = String(body.txHash ?? "");
  const signature = String(body.signature ?? "");
  if (!/^[0-9a-f]{64}$/.test(txHash)) throw new HttpError(400, "txHash must be 64 hex characters");
  if (inv.status !== "open") throw new HttpError(400, `invoice is ${inv.status.replace("_", " ")}`);
  const r = rail(inv.asset);
  const tx = await server().getTransaction(txHash);
  if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new HttpError(400, "transaction not found or not successful");
  const { events } = await hybridFetchEvents(r.client, undefined, { fromLedger: tx.ledger });
  const ev = (events as ConfidentialEvent[]).find((e): e is TransferEvent => e.type === "transfer" && e.txHash === txHash && e.to === d.pool);
  if (!ev) throw new HttpError(400, `no confidential ${inv.asset} transfer to the pool in that transaction`);
  if (!verifySep53(ev.from, privatePaymentMessage(inv.id, txHash), signature)) throw new HttpError(400, "signature is not from the account that sent this transfer");
  if (!(await getStore().setNX(`usedtx:${txHash}`, inv.id))) throw new HttpError(400, "that transfer already paid an invoice");
  const units = r.engine.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer;
  const fee = (units * BigInt(r.asset.feeBps)) / 10_000n;
  inv.status = "paid";
  inv.paid = { units: (units - fee).toString(), fee: fee.toString(), ledger: tx.ledger, tx: txHash, via: "private" };
  await put(inv);
  log(`invoice ${inv.id.slice(0, 12)}… paid privately (${fmt(units)} ${inv.asset})`);
  await payout(inv.asset);
  return publicView((await load(id))!);
}

// --------------------------------------------------------------- payout ---

let prover: CircuitProver | undefined;
function getProver(): CircuitProver {
  if (prover) return prover;
  // bb.js keeps its proving parameters in ~/.bb-crs, and the function's home is read-only:
  // point it at /tmp and seed it with the copy shipped with the app.
  const home = "/tmp";
  const crs = path.join(home, ".bb-crs");
  try {
    fs.mkdirSync(crs, { recursive: true });
    for (const f of ["bn254_g1.dat", "bn254_g2.dat"]) {
      const dst = path.join(crs, f);
      const src = path.join(process.cwd(), "server-assets", "bb-crs", f);
      if (!fs.existsSync(dst) && fs.existsSync(src)) fs.copyFileSync(src, dst);
    }
    process.env.HOME = home;
  } catch (e) {
    log("could not prepare bb.js parameters, it will download them:", e instanceof Error ? e.message : e);
  }
  prover = new CircuitProver(transferCircuit as never);
  return prover;
}

/** Pays every due invoice of one asset whose business is registered. One payer at a time per asset. */
export async function payout(code: string): Promise<void> {
  const s = getStore();
  const ids = await s.smembers(`due:${code}`);
  if (ids.length === 0) return;
  const lock = `lock:payout:${code}`;
  if (!(await s.setNX(lock, String(Date.now()), 240_000))) return; // another request is paying out
  try {
    const r = rail(code);
    const kp = poolKeypair();
    const signer = keypairSigner(kp.secret(), d.networkPassphrase);
    let state = await r.engine.sync();
    if (state.receiving.v > 0n) {
      const m = await submitMerge(r.client, signer, kp.publicKey());
      log(`${code}: merged ${fmt(state.receiving.v)} into the pool's spendable balance (tx ${m.hash.slice(0, 12)}…)`);
      state = await r.engine.sync();
    }
    const me = await r.client.confidentialBalance(kp.publicKey());
    const kAudS = await r.client.auditorKey(me!.auditorId);
    for (const id of ids) {
      const inv = await load(id);
      if (!inv || (inv.status !== "paid" && inv.status !== "waiting_registration")) {
        await s.srem(`due:${code}`, id);
        continue;
      }
      const recipient = await r.client.confidentialBalance(inv.business);
      if (!recipient) {
        if (inv.status !== "waiting_registration") {
          inv.status = "waiting_registration";
          await put(inv);
          log(`invoice ${id.slice(0, 12)}…: business not registered for ${code} yet, waiting`);
        }
        continue;
      }
      const units = BigInt(inv.paid!.units);
      const { v, r: blind } = await r.engine.spendableForProof();
      if (v < units) {
        log(`${code}: pool spendable ${fmt(v)} < ${fmt(units)}, will retry`);
        break;
      }
      const kAudR = await r.client.auditorKey(recipient.auditorId);
      const w = buildTransferWitness({ keys: r.keys, v, r: blind, amount: units, pvkB: recipient.viewingPublicKey, kAudR, kAudS });
      const { proof } = await getProver().prove(w.inputs);
      const t = await submitTransfer(r.client, signer, kp.publicKey(), inv.business, w, proof);
      await r.engine.setSpendable(w.next);
      inv.status = "paid_out";
      inv.payout = { tx: t.hash, at: new Date().toISOString() };
      await put(inv);
      log(`invoice ${id.slice(0, 12)}… paid out in ${code} (tx ${t.hash.slice(0, 12)}…)`);
    }
  } finally {
    await s.del(lock);
  }
}

/** Recognise a payment (optionally from a given transaction), then pay out. */
export async function settle(id: string, txHash?: string) {
  const inv = await load(id);
  if (!inv) throw new HttpError(404, "no such invoice");
  await recognise(inv, txHash);
  await payout(inv.asset);
  return publicView((await load(id))!);
}

/** The daily backstop: every inbox's new InvoicePaid events, then every due payout. */
export async function sweep() {
  const s = getStore();
  const report: Record<string, { recognised: number; due: number; poolSynced: boolean }> = {};
  for (const asset of d.assets) {
    const since = Number((await s.get(`cursor:${asset.inbox}`)) ?? asset.deployedAtLedger);
    const { events, latest } = await invoiceEvents(asset, since);
    let recognised = 0;
    for (const ev of events) {
      const inv = await load(ev.id);
      if (inv && (await applyPaid(inv, ev, asset.code))) recognised++;
    }
    await s.set(`cursor:${asset.inbox}`, String(latest - 1));
    // Keep the pool's own balance state current even when nothing is due: its
    // saved position must stay inside the RPC's ~7-day event window.
    let synced = true;
    if (process.env.POOL_SECRET) {
      try {
        await rail(asset.code).engine.sync();
      } catch (e) {
        synced = false;
        log(`${asset.code}: pool sync failed:`, e instanceof Error ? e.message : e);
      }
    }
    await payout(asset.code);
    report[asset.code] = { recognised, due: (await s.smembers(`due:${asset.code}`)).length, poolSynced: synced };
  }
  return report;
}

// ------------------------------------------------------- auditor keys -----

async function registryHasId(manager: Keypair, id: number): Promise<boolean> {
  const s = server();
  const source = await s.getAccount(manager.publicKey());
  const tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: d.networkPassphrase })
    .addOperation(new Contract(d.auditorRegistry).call("get_key", nativeToScVal(id, { type: "u32" })))
    .setTimeout(30)
    .build();
  return !rpc.Api.isSimulationError(await s.simulateTransaction(tx));
}

/** Registers a business's auditor public key under the next free id (from 100). */
export async function registerAuditor(body: Record<string, unknown>) {
  const point = String(body.point ?? "").toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(point)) throw new HttpError(400, "point must be 128 hex characters (x || y)");
  if (!process.env.REGISTRY_MANAGER_SECRET) throw new HttpError(503, "this service is not set up to register auditor keys");
  const manager = Keypair.fromSecret(process.env.REGISTRY_MANAGER_SECRET);
  const store = getStore();
  const known = await store.get(`auditor:point:${point}`);
  if (known) return JSON.parse(known) as { auditorId: number; tx: string };
  const hour = new Date().toISOString().slice(0, 13);
  if ((await store.incr(`rl:auditor:${hour}`, 3600)) > 20) throw new HttpError(429, "too many auditor registrations this hour, try later");
  let id = Math.max(100, Number((await store.get("auditor:last")) ?? 99) + 1);
  while (await registryHasId(manager, id)) id++;
  const s = server();
  const source = await s.getAccount(manager.publicKey());
  const tx = new TransactionBuilder(source, { fee: "1000", networkPassphrase: d.networkPassphrase })
    .addOperation(
      new Contract(d.auditorRegistry).call(
        "register_key",
        nativeToScVal(id, { type: "u32" }),
        nativeToScVal(Buffer.from(point, "hex")),
        nativeToScVal(manager.publicKey(), { type: "address" }),
      ),
    )
    .setTimeout(60)
    .build();
  const prepared = await s.prepareTransaction(tx);
  prepared.sign(manager);
  const sent = await s.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new HttpError(400, "the registry rejected the key");
  for (let i = 0; i < 40; i++) {
    const res = await s.getTransaction(sent.hash);
    if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const out = { auditorId: id, tx: sent.hash };
      await store.set(`auditor:point:${point}`, JSON.stringify(out));
      await store.set("auditor:last", String(id));
      log(`auditor key registered as id ${id}`);
      return out;
    }
    if (res.status === rpc.Api.GetTransactionStatus.FAILED) throw new HttpError(400, "registry transaction failed (is the point on the curve?)");
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new HttpError(504, "timed out registering the key");
}

export function health() {
  return { ok: true, pool: d.pool, store: getStore().kind, ready: !!process.env.POOL_SECRET, feeSponsor: !!process.env.SPONSOR_SECRET, assets: d.assets.map((a) => ({ code: a.code, inbox: a.inbox })) };
}
