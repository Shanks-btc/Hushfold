/**
 * Feasibility test: can a user with 0 XLM use Hushfold if a sponsor pays?
 *
 *   npx tsx src/sponsor-test.ts
 *
 * Throwaway testnet keys only. Steps, each checked on chain:
 *   1. the sponsor creates the user's account with sponsored reserves (user holds 0 XLM)
 *   2. the user registers a hidden XLM balance; the sponsor fee-bumps the transaction
 *   3. a payer pays the user through the inbox (payer pays its own fee)
 *   4. the user merges, sends privately and withdraws, each fee-bumped
 * After every step: the user's XLM balance and who paid the fee (Horizon fee_account).
 */
import { Address, BASE_FEE, FeeBumpTransaction, Keypair, Operation, Transaction, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import {
  CircuitProver,
  MemoryStore,
  StateEngine,
  buildRegisterWitness,
  buildTransferWitness,
  buildWithdrawWitness,
  submitMerge,
  submitRegister,
  submitTransfer,
  submitWithdraw,
  type Signer,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { assetOf, call, chainClient, confidentialKeys, ensureRegistered, loadDeployment, rpcServer } from "./lib.js";

const d = loadDeployment();
const a = assetOf(d, "XLM");
const server = rpcServer(d);
const HORIZON = "https://horizon-testnet.stellar.org";

async function friendbot(kp: Keypair) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}
async function wait(hash: string) {
  for (let i = 0; i < 40; i++) {
    const t = await server.getTransaction(hash);
    if (t.status === "SUCCESS") return;
    if (t.status === "FAILED") throw new Error(`tx ${hash} failed`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`tx ${hash} timed out`);
}
async function xlm(g: string): Promise<string> {
  const r = await fetch(`${HORIZON}/accounts/${g}`);
  if (r.status === 404) return "no account";
  const j = (await r.json()) as { balances: { asset_type: string; balance: string }[]; num_sponsored: number };
  return `${j.balances.find((b) => b.asset_type === "native")!.balance} XLM (sponsored entries: ${j.num_sponsored})`;
}
async function feePaidBy(hash: string): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`${HORIZON}/transactions/${hash}`);
    if (r.ok) {
      const j = (await r.json()) as { fee_account: string; source_account: string; fee_charged: string };
      return `fee ${Number(j.fee_charged) / 1e7} XLM paid by ${j.fee_account === sponsor.publicKey() ? "SPONSOR" : j.fee_account === user.publicKey() ? "USER" : j.fee_account}; inner source ${j.source_account === user.publicKey() ? "user" : j.source_account}`;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return "not on Horizon yet";
}

/** Signs as the user, then wraps the transaction in a fee bump paid by the sponsor. */
function sponsoredSigner(userKp: Keypair, sponsorKp: Keypair): Signer & { last?: string } {
  const s: Signer & { last?: string } = {
    publicKey: userKp.publicKey(),
    async sign(txXdr: string) {
      const inner = TransactionBuilder.fromXDR(txXdr, d.networkPassphrase) as Transaction;
      inner.sign(userKp);
      // Outer per-operation fee: the inner fee (which includes the Soroban resource fee) covers it.
      const bump = TransactionBuilder.buildFeeBumpTransaction(sponsorKp, inner.fee, inner, d.networkPassphrase);
      bump.sign(sponsorKp);
      s.last = bump.hash().toString("hex");
      return bump.toXDR();
    },
  };
  return s;
}

const sponsor = Keypair.random();
const payer = Keypair.random();
const friend = Keypair.random();
const user = Keypair.random();
const out: Record<string, string> = {};
const log = (k: string, v: string) => {
  out[k] = v;
  console.log(`${k}: ${v}`);
};

await Promise.all([friendbot(sponsor), friendbot(payer), friendbot(friend)]);
log("sponsor", sponsor.publicKey());
log("user", user.publicKey());

// 1. Sponsored account: the sponsor pays the user's base reserve; the user starts with 0 XLM.
{
  const src = await server.getAccount(sponsor.publicKey());
  const t = new TransactionBuilder(src, { fee: "1000", networkPassphrase: d.networkPassphrase })
    .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: user.publicKey() }))
    .addOperation(Operation.createAccount({ destination: user.publicKey(), startingBalance: "0" }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: user.publicKey() }))
    .setTimeout(60)
    .build();
  t.sign(sponsor, user);
  const s = await server.sendTransaction(t);
  if (s.status === "ERROR") throw new Error(`create: ${JSON.stringify(s.errorResult)}`);
  await wait(s.hash);
  log("1 create", `${s.hash} | user now ${await xlm(user.publicKey())}`);
}

const signer = sponsoredSigner(user, sponsor);
const client = chainClient(d, a);

// 2. Register, fee-bumped.
{
  const keys = confidentialKeys(user, a.ctoken);
  const w = buildRegisterWitness(keys, user.publicKey());
  const prover = new CircuitProver(loadCircuit("register"));
  const { proof } = await prover.prove(w.inputs);
  const r = await submitRegister(client, signer, user.publicKey(), d.defaultAuditorId, w, proof);
  await prover.destroy();
  log("2 register", `${r.hash} | ${await feePaidBy(r.hash)} | user ${await xlm(user.publicKey())}`);
}

// 3. Payer pays the user 3 XLM through the inbox (an ordinary payer transaction).
{
  const s = await call(d, payer, a.inbox, "pay", [new Address(payer.publicKey()).toScVal(), new Address(user.publicKey()).toScVal(), nativeToScVal(30_000_000n, { type: "i128" })]);
  if (!s.ok) throw new Error(`pay: ${s.error}`);
  log("3 pay in", `${s.hash} | user ${await xlm(user.publicKey())}`);
}

// 4a. Merge received into spendable, fee-bumped.
{
  const r = await submitMerge(client, signer, user.publicKey());
  log("4a merge", `${r.hash} | ${await feePaidBy(r.hash)} | user ${await xlm(user.publicKey())}`);
}

const engine = new StateEngine({ client, store: new MemoryStore(), keys: confidentialKeys(user, a.ctoken), address: user.publicKey(), fromLedger: a.syncFromLedger });
const st = await engine.sync();
log("hidden spendable", `${Number(st.spendable.v) / 1e7} XLM`);

// 4b. Private send of 1 XLM to a registered friend, fee-bumped.
{
  await ensureRegistered(d, a, friend);
  const me = await client.confidentialBalance(user.publicKey());
  const rec = await client.confidentialBalance(friend.publicKey());
  const [kAudR, kAudS] = await Promise.all([client.auditorKey(rec!.auditorId), client.auditorKey(me!.auditorId)]);
  const { v, r } = await engine.spendableForProof();
  const w = buildTransferWitness({ keys: confidentialKeys(user, a.ctoken), v, r, amount: 10_000_000n, pvkB: rec!.viewingPublicKey, kAudR, kAudS });
  const prover = new CircuitProver(loadCircuit("transfer"));
  const { proof } = await prover.prove(w.inputs);
  const s = await submitTransfer(client, signer, user.publicKey(), friend.publicKey(), w, proof);
  await prover.destroy();
  log("4b send", `${s.hash} | ${await feePaidBy(s.hash)} | user ${await xlm(user.publicKey())}`);
}

// 4c. Withdraw 0.5 XLM to the user's own public balance, fee-bumped.
{
  await engine.sync();
  const me = await client.confidentialBalance(user.publicKey());
  const kAudS = await client.auditorKey(me!.auditorId);
  const { v, r } = await engine.spendableForProof();
  const w = buildWithdrawWitness({ keys: confidentialKeys(user, a.ctoken), v, r, amount: 5_000_000n, kAudS });
  const prover = new CircuitProver(loadCircuit("withdraw"));
  const { proof } = await prover.prove(w.inputs);
  const s = await submitWithdraw(client, signer, user.publicKey(), user.publicKey(), 5_000_000n, w, proof);
  await prover.destroy();
  log("4c withdraw", `${s.hash} | ${await feePaidBy(s.hash)} | user ${await xlm(user.publicKey())}`);
}

const fs = await import("node:fs");
fs.mkdirSync("../bench/results", { recursive: true });
const file = `../bench/results/sponsor-test-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
fs.writeFileSync(file, JSON.stringify({ kind: "sponsor-feasibility", network: d.network, asset: a.code, at: new Date().toISOString(), steps: out }, null, 2));
console.log(`saved ${file}`);
void BASE_FEE;
void FeeBumpTransaction;
