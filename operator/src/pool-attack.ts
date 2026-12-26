/**
 * Attacks on the private pools and Hushfold's relay (npm run attack:pool). Uses the transactions
 * the last pool check made (docs/pool-check.json) and a fresh attacker account:
 *   on chain: spend the same notes twice, redirect a withdrawal, take more than the proof allows,
 *             alter the proof;
 *   the relay: make it the sender of a deposit (which would pull its own tokens), call another
 *             contract, sign for another sender, pay a huge fee.
 * Writes bench/results/attacks-<time>.json, merged into the README.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Address, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const POOLS = JSON.parse(fs.readFileSync(path.join(root, "deployments/pools-testnet.json"), "utf8")) as { rpcUrl: string; networkPassphrase: string; pools: { poolContractId: string }[] };
const HORIZON = "https://horizon-testnet.stellar.org";
const BASE = (process.env.BASE ?? "https://hushfold.vercel.app").replace(/\/$/, "");
const server = new rpc.Server(POOLS.rpcUrl);
const ERR: Record<number, string> = { 1: "NotAuthorized", 6: "WrongExtAmount", 7: "InvalidProof", 8: "UnknownRoot", 9: "AlreadySpentNullifier", 10: "WrongExtHash", 13: "NonCanonicalPublicInput" };

interface Result { attack: string; how: string; refused: boolean; evidence: string; tx?: string }
const results: Result[] = [];
const record = (r: Result) => { results.push(r); console.log(`${r.refused ? "REFUSED" : "NOT REFUSED"}  ${r.attack}\n          ${r.evidence}`); };

const check = JSON.parse(fs.readFileSync(path.join(root, "docs/pool-check.json"), "utf8")) as { results: { check: string; tx?: string }[]; heldBackWithdrawal?: string };
const txFor = (re: RegExp) => check.results.find((r) => re.test(r.check) && r.tx)?.tx;
const sendTx = txFor(/sends 2 XLM to B privately/)!;
const withdrawTx = txFor(/withdraws 1 XLM/)!;
const depositTx = txFor(/moves 5 XLM into the pool/)!;

/** The pool call a recorded transaction made: contract, and its three arguments [proof, ext_data, sender]. */
async function callOf(hash: string): Promise<{ pool: string; args: xdr.ScVal[] }> {
  const t = (await (await fetch(`${HORIZON}/transactions/${hash}`)).json()) as { envelope_xdr: string };
  const env = xdr.TransactionEnvelope.fromXDR(t.envelope_xdr, "base64");
  const tx = env.switch() === xdr.EnvelopeType.envelopeTypeTx() ? env.v1().tx() : env.feeBump().tx().innerTx().v1().tx();
  const call = tx.operations()[0]!.body().invokeHostFunctionOp().hostFunction().invokeContract();
  return { pool: Address.fromScAddress(call.contractAddress()).toString(), args: call.args() };
}
const errOf = (e: unknown) => {
  const m = String((e as Error)?.message ?? e);
  const n = Number(m.match(/Error\(Contract, #(\d+)\)/)?.[1] ?? NaN);
  return Number.isNaN(n) ? m.slice(0, 120) : `Error(Contract, #${n}) ${ERR[n] ?? ""}`.trim();
};
/** Rebuilds an ext_data map with one field replaced. */
function withExt(ext: xdr.ScVal, field: string, value: xdr.ScVal): xdr.ScVal {
  return xdr.ScVal.scvMap(ext.map()!.map((e) => (e.key().sym().toString() === field ? new xdr.ScMapEntry({ key: e.key(), val: value }) : e)));
}
function withProofByte(proof: xdr.ScVal): xdr.ScVal {
  // proof is { proof: { a, b, c }, root, ... }; flip one bit of point A of the Groth16 proof itself.
  return xdr.ScVal.scvMap(proof.map()!.map((e) => {
    if (e.key().sym().toString() !== "proof") return e;
    const inner = e.val().map()!.map((p) => {
      if (p.key().sym().toString() !== "a") return p;
      const b = Buffer.from(p.val().bytes());
      b.writeUInt8(b.readUInt8(b.length - 1) ^ 1, b.length - 1);
      return new xdr.ScMapEntry({ key: p.key(), val: xdr.ScVal.scvBytes(b) });
    });
    return new xdr.ScMapEntry({ key: e.key(), val: xdr.ScVal.scvMap(inner) });
  }));
}

async function attempt(attacker: Keypair, pool: string, args: xdr.ScVal[]): Promise<string> {
  const acc = await server.getAccount(attacker.publicKey());
  const tx = new TransactionBuilder(acc, { fee: "10000000", networkPassphrase: POOLS.networkPassphrase }).addOperation(new Contract(pool).call("transact", ...args)).setTimeout(60).build();
  try {
    const prepared = await server.prepareTransaction(tx);
    prepared.sign(attacker);
    const sent = await server.sendTransaction(prepared);
    const done = await server.pollTransaction(sent.hash, { attempts: 30 });
    return done.status === "SUCCESS" ? `ACCEPTED ${sent.hash}` : `failed on chain ${sent.hash}`;
  } catch (e) {
    return `refused in simulation: ${errOf(e)}`;
  }
}

const attacker = Keypair.random();
await fetch(`https://friendbot.stellar.org/?addr=${attacker.publicKey()}`);
const me = nativeToScVal(attacker.publicKey(), { type: "address" });

{
  const { pool, args } = await callOf(sendTx);
  const r = await attempt(attacker, pool, [args[0]!, args[1]!, me]);
  record({ attack: "Spend the same pool notes twice: replay a private send", how: "resubmit a confirmed private send's proof and data from another account", refused: !r.startsWith("ACCEPTED"), evidence: r });
}
{
  // A fresh withdrawal the pool check made but never sent: its notes are unspent, so the checks below are the ones that refuse.
  if (!check.heldBackWithdrawal) throw new Error("run npm run pool first: it holds back a fresh withdrawal for these attacks");
  const env = xdr.TransactionEnvelope.fromXDR(check.heldBackWithdrawal, "base64");
  const call = env.v1().tx().operations()[0]!.body().invokeHostFunctionOp().hostFunction().invokeContract();
  const pool = Address.fromScAddress(call.contractAddress()).toString();
  const args = call.args();
  const r1 = await attempt(attacker, pool, [args[0]!, withExt(args[1]!, "recipient", me), me]);
  record({ attack: "Redirect a pool withdrawal to yourself", how: "take an unsent withdrawal's proof and swap the recipient for the attacker", refused: !r1.startsWith("ACCEPTED"), evidence: r1 });
  const ext = scValToNative(args[1]!) as { ext_amount: bigint };
  const r2 = await attempt(attacker, pool, [args[0]!, withExt(args[1]!, "ext_amount", nativeToScVal(BigInt(ext.ext_amount) * 10n, { type: "i256" })), me]);
  record({ attack: "Withdraw more than the proof allows", how: "take an unsent withdrawal's proof and multiply its amount by ten", refused: !r2.startsWith("ACCEPTED"), evidence: r2 });
  const r3 = await attempt(attacker, pool, [withProofByte(args[0]!), args[1]!, me]);
  record({ attack: "Alter a Groth16 proof", how: "flip one bit of an unsent withdrawal's proof", refused: !r3.startsWith("ACCEPTED"), evidence: r3 });
  // Control: the same withdrawal, untouched, goes through, and pays the original recipient only.
  const r4 = await attempt(attacker, pool, [args[0]!, args[1]!, me]);
  record({ attack: "Control: the untouched withdrawal is accepted, and pays only its own recipient", how: "", refused: r4.startsWith("ACCEPTED"), evidence: r4, tx: r4.split(" ")[1] });
  void withdrawTx;
}

// The relay.
const relayInfo = (await (await fetch(`${BASE}/api/pool/relay`)).json()) as { relay: string };
const relayAcc = await server.getAccount(relayInfo.relay);
const asRelay = (contract: string, fn: string, args: xdr.ScVal[], fee = "1000000") =>
  new TransactionBuilder(relayAcc, { fee, networkPassphrase: POOLS.networkPassphrase }).addOperation(new Contract(contract).call(fn, ...args)).setTimeout(60).build().toXDR();
const ask = async (x: string) => {
  const r = await fetch(`${BASE}/api/pool/relay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ xdr: x }) });
  const j = (await r.json()) as { error?: string; xdr?: string };
  return { ok: r.ok, said: j.error ?? "signed" };
};
const relayAddr = nativeToScVal(relayInfo.relay, { type: "address" });
{
  const d = await callOf(depositTx);
  const r = await ask(asRelay(d.pool, "transact", [d.args[0]!, d.args[1]!, relayAddr]));
  record({ attack: "Make the relay the sender of a deposit (paid from its own tokens)", how: "a real deposit's proof and data with the relay as source and sender", refused: !r.ok, evidence: `relay: ${r.said}` });
  const s = await callOf(sendTx);
  const r2 = await ask(asRelay(s.pool, "transact", [s.args[0]!, s.args[1]!, me]));
  record({ attack: "Get the relay to sign for another sender", how: "a pool transfer whose sender is the attacker, relay as source", refused: !r2.ok, evidence: `relay: ${r2.said}` });
  const r3 = await ask(asRelay("CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC", "transfer", [relayAddr, me, nativeToScVal(10_000_000n, { type: "i128" })]));
  record({ attack: "Get the relay to sign a token transfer from itself", how: "XLM token transfer from the relay to the attacker, relay as source", refused: !r3.ok, evidence: `relay: ${r3.said}` });
  const r4 = await ask(asRelay(s.pool, "transact", [s.args[0]!, s.args[1]!, relayAddr], "900000000"));
  record({ attack: "Make the relay pay a huge fee", how: "a pool transfer asking for a 90 XLM fee", refused: !r4.ok, evidence: `relay: ${r4.said}` });
}

const control = results.findIndex((r) => r.attack.startsWith("Control"));
if (control >= 0) { const c = results.splice(control, 1)[0]!; console.log(`control: ${c.evidence}`); if (!c.refused) process.exitCode = 1; }
const ranAt = new Date().toISOString();
const out = path.join(root, "bench", "results", `attacks-${ranAt.replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(out, JSON.stringify({ ranAt, network: "testnet", attacker: attacker.publicKey(), results }, null, 1));
console.log(`\n${results.filter((r) => r.refused).length} of ${results.length} attacks refused. Wrote ${path.relative(root, out)}`);
