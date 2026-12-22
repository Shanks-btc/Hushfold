/**
 * Benchmark: N real confidential payments on testnet, measured.
 *
 *   ASSET=XLM N=50 npm run bench
 *
 * Two bench accounts (created and funded on first run, kept in data/) pay
 * each other N random amounts with confidential transfers. For every payment
 * it records:
 *   - proof time and submit time,
 *   - the fee charged,
 *   - whether the amount, or the sender's new balance, appears anywhere in
 *     everything the network stores about the transaction (raw XDR in three
 *     integer encodings, plus the RPC's decoded JSON as text),
 *   - whether the recipient decrypts exactly the amount sent,
 *   - whether the business auditor key decrypts it, and a random key does not.
 * Results go to bench/results/<asset>-<time>.json and are printed as a table.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import {
  CircuitProver,
  MemoryStore,
  StateEngine,
  auditTransfer,
  buildTransferWitness,
  disclosureNonce,
  hybridFetchEvents,
  randomScalar,
  submitDeposit,
  submitMerge,
  submitTransfer,
  type ConfidentialEvent,
  type TransferEvent,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { amount as fmt, assetOf, chainClient, confidentialKeys, ensureRegistered, findAmount, loadDeployment, rawTransaction, signerFor } from "./lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const d = loadDeployment();
const a = assetOf(d);
const N = Number(process.env.N ?? 20);
const MAX = BigInt(Math.round(Number(process.env.MAX ?? 2) * 1e7)); // largest amount, in units
const MIN = 100_000n; // 0.01
const auditorSecret = process.env.AUDITOR_SECRET ? BigInt(process.env.AUDITOR_SECRET) : null;
const client = chainClient(d, a);
const log = (...x: unknown[]) => console.log(...x);

// ------------------------------------------------------------- accounts ---
const dataDir = path.join(root, "operator", "data");
fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const accFile = path.join(dataDir, "bench-accounts.json");
const acc: { a: string; b: string } = fs.existsSync(accFile)
  ? JSON.parse(fs.readFileSync(accFile, "utf8"))
  : { a: Keypair.random().secret(), b: Keypair.random().secret() };
fs.writeFileSync(accFile, JSON.stringify(acc), { mode: 0o600 });
const A = Keypair.fromSecret(acc.a);
const B = Keypair.fromSecret(acc.b);
for (const kp of [A, B]) {
  const r = await fetch(`${d.horizonUrl}/accounts/${kp.publicKey()}`);
  if (r.status === 404) {
    log(`funding ${kp.publicKey()} with Friendbot`);
    await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  }
  const reg = await ensureRegistered(d, a, kp);
  if (reg) log(`registered ${kp.publicKey()} for ${a.code}`);
}

const keysA = confidentialKeys(A, a.ctoken);
const keysB = confidentialKeys(B, a.ctoken);
const engineA = new StateEngine({ client, store: new MemoryStore(), keys: keysA, address: A.publicKey(), fromLedger: a.syncFromLedger });
const engineB = new StateEngine({ client, store: new MemoryStore(), keys: keysB, address: B.publicKey(), fromLedger: a.syncFromLedger });
const signerA = signerFor(A, d);

// Make sure A has enough spendable balance for the whole run.
let state = await engineA.sync();
const need = MAX * BigInt(N);
if (state.spendable.v + state.receiving.v < need) {
  const top = need - state.spendable.v - state.receiving.v + 10_000_000n;
  log(`depositing ${fmt(top)} ${a.code} into the sender's confidential balance`);
  await submitDeposit(client, signerA, A.publicKey(), A.publicKey(), top);
  state = await engineA.sync();
}
if (state.receiving.v > 0n) {
  await submitMerge(client, signerA, A.publicKey());
  state = await engineA.sync();
}

// ------------------------------------------------------------------ run ---
interface Run {
  i: number;
  tx: string;
  amount: string;
  proveMs: number;
  submitMs: number;
  feeStroops: string;
  amountFound: string[];
  balanceFound: string[];
  recipientDecrypts?: boolean;
  auditorDecrypts?: boolean;
  randomKeyDecrypts?: boolean;
}
const runs: Run[] = [];
const prover = new CircuitProver(loadCircuit("transfer"));
const recipient = (await client.confidentialBalance(B.publicKey()))!;
const sender = (await client.confidentialBalance(A.publicKey()))!;
const [kAudR, kAudS] = await Promise.all([client.auditorKey(recipient.auditorId), client.auditorKey(sender.auditorId)]);
const startLedger = (await (await fetch(d.rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }) })).json()).result.sequence as number;

for (let i = 1; i <= N; i++) {
  const units = MIN + BigInt(Math.floor(Math.random() * Number(MAX - MIN)));
  const { v, r } = await engineA.spendableForProof();
  const w = buildTransferWitness({ keys: keysA, v, r, amount: units, pvkB: recipient.viewingPublicKey, kAudR, kAudS });
  const t0 = Date.now();
  const { proof } = await prover.prove(w.inputs);
  const t1 = Date.now();
  const sent = await submitTransfer(client, signerA, A.publicKey(), B.publicKey(), w, proof);
  const t2 = Date.now();
  await engineA.setSpendable(w.next);
  const raw = await rawTransaction(d, sent.hash);
  const run: Run = {
    i,
    tx: sent.hash,
    amount: units.toString(),
    proveMs: t1 - t0,
    submitMs: t2 - t1,
    feeStroops: raw ? raw.feeCharged.toString() : "?",
    amountFound: raw ? findAmount(raw, units) : ["transaction not retrievable"],
    balanceFound: raw ? findAmount(raw, v - units) : [],
  };
  runs.push(run);
  log(
    `${String(i).padStart(3)} ${fmt(units).padStart(10)} ${a.code}  prove ${(run.proveMs / 1000).toFixed(1)}s  submit ${(run.submitMs / 1000).toFixed(1)}s  ` +
      `fee ${run.feeStroops}  amount in tx: ${run.amountFound.length ? run.amountFound.join(", ") : "no"}`,
  );
}
await prover.destroy();

// ----------------------------------------------- decryption checks ---
const { events } = await hybridFetchEvents(client, undefined, { fromLedger: startLedger });
const byTx = new Map<string, TransferEvent>();
for (const ev of events as ConfidentialEvent[]) if (ev.type === "transfer") byTx.set(ev.txHash, ev);
const randomKey = randomScalar();
for (const run of runs) {
  const ev = byTx.get(run.tx);
  if (!ev) continue;
  const want = BigInt(run.amount);
  run.recipientDecrypts = engineB.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer === want;
  if (auditorSecret !== null) {
    const au = auditTransfer(auditorSecret, ev);
    run.auditorDecrypts = au.channelsAgree && au.amount === want;
  }
  const rk = auditTransfer(randomKey, ev);
  run.randomKeyDecrypts = rk.channelsAgree && rk.amount === want;
}

// -------------------------------------------------------------- report ---
const n = runs.length;
const median = (xs: number[]) => {
  const s = [...xs].sort((x, y) => x - y);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0;
};
const count = (f: (r: Run) => boolean) => runs.filter(f).length;
const summary = {
  asset: a.code,
  network: d.network,
  ranAt: new Date().toISOString(),
  payments: n,
  amountFoundInTx: count((r) => r.amountFound.length > 0),
  senderBalanceFoundInTx: count((r) => r.balanceFound.length > 0),
  recipientDecryptsExactly: count((r) => r.recipientDecrypts === true),
  auditorKeyDecrypts: auditorSecret === null ? null : count((r) => r.auditorDecrypts === true),
  randomKeyDecrypts: count((r) => r.randomKeyDecrypts === true),
  medianProveSeconds: +(median(runs.map((r) => r.proveMs)) / 1000).toFixed(2),
  medianSubmitSeconds: +(median(runs.map((r) => r.submitMs)) / 1000).toFixed(2),
  medianFeeStroops: median(runs.map((r) => Number(r.feeStroops) || 0)),
  sender: A.publicKey(),
  recipient: B.publicKey(),
};
const outDir = path.join(root, "bench", "results");
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `${a.code}-${summary.ranAt.replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(out, JSON.stringify({ summary, runs }, null, 1));
log("\n" + JSON.stringify(summary, null, 1));
log(`\nwrote ${path.relative(root, out)}`);
