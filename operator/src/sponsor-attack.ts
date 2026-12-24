/**
 * Attacks on the fee sponsor: try to make Hushfold pay for, or sign, something
 * it should not.
 *
 *   POOL_SERVICE_URL=http://localhost:3000/api npx tsx src/sponsor-attack.ts
 *
 * Throwaway testnet keys. Nothing here is submitted to the network except the
 * attacker's own funding: each attack asks the service to sponsor a crafted
 * transaction and records the answer. Writes bench/results/attacks-<time>.json,
 * merged with the other attack files by name.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Asset, Contract, Keypair, Operation, Transaction, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { assetOf, loadDeployment } from "./lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const d = loadDeployment();
const xlm = assetOf(d, "XLM");
const POOL = process.env.POOL_SERVICE_URL ?? "http://localhost:3000/api";
const server = new rpc.Server(d.rpcUrl);

interface Result {
  attack: string;
  how: string;
  refused: boolean;
  evidence: string;
}
const results: Result[] = [];
const record = (r: Result) => {
  results.push(r);
  console.log(`${r.refused ? "REFUSED" : "NOT REFUSED"}  ${r.attack}\n          ${r.evidence}`);
};

const info = (await (await fetch(`${POOL}/sponsor`)).json()) as { sponsor: string | null };
if (!info.sponsor) throw new Error(`no fee sponsor at ${POOL}`);
const sponsor = info.sponsor;
const attacker = Keypair.random();
await fetch(`https://friendbot.stellar.org?addr=${attacker.publicKey()}`);
console.log(`sponsor ${sponsor}\nattacker ${attacker.publicKey()}\n`);

async function ask(xdr: string) {
  const r = await fetch(`${POOL}/sponsor`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ xdr }) });
  const j = (await r.json()) as { xdr?: string; error?: string };
  return { status: r.status, ok: r.ok && !!j.xdr, error: j.error };
}
async function build(ops: ReturnType<typeof Operation.payment>[], opts: { fee?: string; source?: string; sign?: Keypair[] } = {}) {
  const acct = await server.getAccount(opts.source ?? attacker.publicKey());
  let b = new TransactionBuilder(acct, { fee: opts.fee ?? "1000", networkPassphrase: d.networkPassphrase });
  for (const op of ops) b = b.addOperation(op);
  const t = b.setTimeout(120).build();
  for (const k of opts.sign ?? [attacker]) t.sign(k);
  return t;
}
const merge = () => new Contract(xlm.ctoken).call("merge", nativeToScVal(attacker.publicKey(), { type: "address" }));
const refusedWith = (r: { status: number; ok: boolean; error?: string }) => (r.ok ? `sponsored (${r.status})` : `refused (${r.status}): ${r.error}`);

{
  const t = await build([Operation.payment({ destination: sponsor, asset: Asset.native(), amount: "1" })]);
  const r = await ask(t.toXDR());
  record({ attack: "Get a plain XLM payment sponsored", how: "a signed classic payment, not a Hushfold contract call", refused: !r.ok, evidence: refusedWith(r) });
}
{
  const sac = Asset.native().contractId(d.networkPassphrase);
  const op = new Contract(sac).call("transfer", nativeToScVal(attacker.publicKey(), { type: "address" }), nativeToScVal(sponsor, { type: "address" }), nativeToScVal(1n, { type: "i128" }));
  const r = await ask((await build([op as never])).toXDR());
  record({ attack: "Get another contract's call sponsored", how: "a call to the native XLM token contract", refused: !r.ok, evidence: refusedWith(r) });
}
{
  const op = new Contract(xlm.inbox).call("set_fee", nativeToScVal(0, { type: "u32" }));
  const r = await ask((await build([op as never])).toXDR());
  record({ attack: "Get an inbox admin call sponsored", how: "inbox.set_fee, a Hushfold contract but not a sponsored function", refused: !r.ok, evidence: refusedWith(r) });
}
{
  const r = await ask((await build([merge() as never], { fee: "50000000" })).toXDR());
  record({ attack: "Make the sponsor pay a huge fee", how: "an allowed call (merge) asking for a 5 XLM fee", refused: !r.ok, evidence: refusedWith(r) });
}
{
  const op = new Contract(xlm.ctoken).call("merge", nativeToScVal(sponsor, { type: "address" }));
  const t = await build([op as never], { source: sponsor, sign: [] });
  const r = await ask(t.toXDR());
  record({ attack: "Make the sponsor the transaction's source", how: "an allowed call whose transaction source is the sponsor account", refused: !r.ok, evidence: refusedWith(r) });
}
{
  const t = await build([Operation.invokeContractFunction({ contract: xlm.ctoken, function: "merge", args: [nativeToScVal(attacker.publicKey(), { type: "address" })], source: sponsor }) as never]);
  const r = await ask(t.toXDR());
  record({ attack: "Run the operation as the sponsor", how: "the attacker's transaction, with the operation's source set to the sponsor", refused: !r.ok, evidence: refusedWith(r) });
}
{
  const t = await build([merge() as never, merge() as never]);
  const r = await ask(t.toXDR());
  record({ attack: "Sneak a second operation in", how: "two allowed calls in one transaction", refused: !r.ok, evidence: refusedWith(r) });
}
{
  const t = await build([merge() as never], { sign: [] });
  const r = await ask(t.toXDR());
  record({ attack: "Get an unsigned transaction sponsored", how: "an allowed call nobody signed", refused: !r.ok, evidence: refusedWith(r) });
}
{
  const inner = await build([merge() as never]);
  const bump = TransactionBuilder.buildFeeBumpTransaction(attacker, "2000", inner as Transaction, d.networkPassphrase);
  bump.sign(attacker);
  const r = await ask(bump.toXDR());
  record({ attack: "Send a fee bump for re-wrapping", how: "a fee-bump transaction instead of an inner one", refused: !r.ok, evidence: refusedWith(r) });
}
{
  let n = 0;
  let last = { status: 0, ok: true, error: undefined as string | undefined };
  for (; n < 45; n++) {
    last = await ask((await build([merge() as never])).toXDR());
    if (!last.ok) break;
  }
  record({ attack: "Use more than the daily sponsored allowance", how: "the same account asks again and again", refused: !last.ok && last.status === 429, evidence: `sponsored ${n} times, then ${refusedWith(last)}` });
}
{
  const r = await fetch(`${POOL}/sponsor/account`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: attacker.publicKey() }) });
  const j = (await r.json()) as { error?: string };
  record({ attack: "Open an account that already exists", how: "ask the service to open (and fund the reserve of) an existing account", refused: !r.ok, evidence: r.ok ? "accepted" : `refused (${r.status}): ${j.error}` });
}

const outDir = path.join(root, "bench", "results");
fs.mkdirSync(outDir, { recursive: true });
const ranAt = new Date().toISOString();
const out = path.join(outDir, `attacks-${ranAt.replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(out, JSON.stringify({ ranAt, network: d.network, kind: "fee sponsor", sponsor, attacker: attacker.publicKey(), results }, null, 1));
console.log(`\n${results.filter((r) => r.refused).length} of ${results.length} attacks refused. Wrote ${path.relative(root, out)}`);
