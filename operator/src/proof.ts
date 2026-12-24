/**
 * Proof run: every Hushfold flow, for real, on the deployed inbox.
 *
 *   ASSET=XLM AUDITOR_SECRET=... npm run proof
 *
 * Creates three fresh testnet accounts (payer, business, newcomer) and runs,
 * in order:
 *   1. pay a registered business            inbox.pay            -> DepositedPrivately
 *   2. pay someone not signed up yet        inbox.pay            -> HeldPending
 *   3. they sign up, anyone moves it in     register + claim     -> Claimed
 *   4. pay an invoice from a public balance pay_invoice + pool   -> business paid by confidential transfer
 *   4b. hide your own money                deposit + merge      -> spendable hidden balance
 *   5. send privately                       confidential transfer
 *   6. pay an invoice from a hidden balance confidential transfer to the pool + signed note -> payout
 *   7. withdraw to a public balance         confidential withdraw
 *   8. receipt for one payment              recipient disclosure, checked by a verifier with no account
 *   9. the business's auditor reads it      auditor key decrypts, a random key does not
 *  10. take a held payment out as plain tokens  withdraw_pending
 *  11. use it with no XLM                  the service opens the account and pays every fee
 * Every confidential transaction is scanned for its amount the same way as
 * the bench. Needs the pool service running (POOL_URL, default
 * http://localhost:3000/api, the app's own API). Writes bench/results/proof-<asset>-<time>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Address, Keypair, Transaction, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import {
  CircuitProver,
  DisclosureVerifyError,
  MemoryStore,
  StateEngine,
  auditTransfer,
  buildTransferWitness,
  buildWithdrawWitness,
  generateRecipientKeys,
  hybridFetchEvents,
  newDisclosureRequest,
  proveRecipientDisclosure,
  proverFromArtifact,
  randomScalar,
  sep53Payload,
  submitDeposit,
  buildRegisterWitness,
  submitMerge,
  submitRegister,
  submitTransfer,
  submitWithdraw,
  verifyDisclosure,
  type ConfidentialEvent,
  type TransferEvent,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { amount as fmt, assetOf, call, chainClient, confidentialKeys, ensureRegistered, findAmount, loadDeployment, rawTransaction, signerFor } from "./lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const d = loadDeployment();
const a = assetOf(d, process.env.ASSET ?? "XLM");
const POOL = process.env.POOL_URL ?? "http://localhost:3000/api";
const auditorSecret = process.env.AUDITOR_SECRET ? BigInt(process.env.AUDITOR_SECRET) : null;
const client = chainClient(d, a);
const U = (x: number) => BigInt(Math.round(x * 1e7));
const addr = (s: string) => new Address(s).toScVal();
const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Step {
  step: string;
  what: string;
  ok: boolean;
  result: string;
  tx?: string;
  seconds?: number;
  amountInTx?: string[]; // only for transactions meant to hide the amount
}
const steps: Step[] = [];
function record(s: Step) {
  steps.push(s);
  console.log(`${s.ok ? "ok  " : "FAIL"} ${s.step}: ${s.result}${s.tx ? `  tx ${s.tx}` : ""}`);
}
async function scan(tx: string, units: bigint) {
  const raw = await rawTransaction(d, tx);
  return raw ? findAmount(raw, units) : ["transaction not retrievable"];
}
async function fund(kp: Keypair) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}
async function poolJson(p: string, init?: RequestInit) {
  const r = await fetch(`${POOL}${p}`, { ...init, headers: { "content-type": "application/json" } });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}
async function waitForPayout(id: string, maxMs = 180_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const { body } = await poolJson(`/invoices/${id}`);
    const payout = body.payout as { tx: string } | undefined;
    if (payout?.tx) return { tx: payout.tx, seconds: (Date.now() - t0) / 1000, invoice: body };
    await sleep(3000);
  }
  throw new Error(`no payout for invoice ${id} after ${maxMs / 1000}s`);
}
const sep53 = (kp: Keypair, m: string) => kp.sign(Buffer.from(sep53Payload(new TextEncoder().encode(m)))).toString("base64");

if (!(await fetch(`${POOL}/health`).then((r) => r.ok).catch(() => false))) throw new Error(`pool service not reachable at ${POOL}`);

// ------------------------------------------------------------- accounts ---
const payer = Keypair.random();
const biz = Keypair.random();
const newcomer = Keypair.random();
const leaver = Keypair.random();
for (const kp of [payer, biz, newcomer, leaver]) await fund(kp);
console.log(`payer ${payer.publicKey()}\nbusiness ${biz.publicKey()}\nnewcomer ${newcomer.publicKey()}\nleaver ${leaver.publicKey()}\n`);
await ensureRegistered(d, a, payer);
await ensureRegistered(d, a, biz);

// 1. Pay a registered business.
{
  const units = U(1);
  const t = Date.now();
  const s = await call(d, payer, a.inbox, "pay", [addr(payer.publicKey()), addr(biz.publicKey()), i128(units)]);
  record({ step: "Pay a registered business", what: `inbox.pay 1 ${a.code}`, ok: s.ok, tx: s.hash, seconds: (Date.now() - t) / 1000, result: s.ok ? `landed in the business's confidential balance` : String(s.error) });
}

// 2. Pay someone not signed up yet.
{
  const s = await call(d, payer, a.inbox, "pay", [addr(payer.publicKey()), addr(newcomer.publicKey()), i128(U(0.5))]);
  record({ step: "Pay someone not signed up yet", what: `inbox.pay 0.5 ${a.code} to an unregistered account`, ok: s.ok, tx: s.hash, result: s.ok ? "held by the inbox for them" : String(s.error) });
}

// 3. They sign up; anyone moves it into their confidential balance.
{
  const t = Date.now();
  const reg = await ensureRegistered(d, a, newcomer);
  const s = await call(d, payer, a.inbox, "claim", [addr(newcomer.publicKey())]);
  const eng = new StateEngine({ client, store: new MemoryStore(), keys: confidentialKeys(newcomer, a.ctoken), address: newcomer.publicKey(), fromLedger: a.syncFromLedger });
  const st = await eng.sync();
  const got = st.spendable.v + st.receiving.v;
  record({
    step: "They sign up, the held payment moves in",
    what: "register (proof made locally), then claim called by someone else",
    ok: s.ok && got === U(0.5) - (U(0.5) * 25n) / 10_000n,
    tx: s.hash,
    seconds: (Date.now() - t) / 1000,
    result: `registered${reg ? ` (tx ${reg})` : ""}; their decrypted balance is ${fmt(got)} ${a.code}`,
  });
}

// 4. Invoice paid from a public balance.
{
  const inv = await poolJson("/invoices", { method: "POST", body: JSON.stringify({ business: biz.publicKey(), asset: a.code, amount: "2", label: "Proof run, public" }) });
  const id = inv.body.id as string;
  const s = await call(d, payer, a.inbox, "pay_invoice", [addr(payer.publicKey()), xdr.ScVal.scvBytes(Buffer.from(id, "hex")), i128(U(2))]);
  // What the app does right after paying: tell the service which transaction paid.
  const paidAt = Date.now();
  if (s.ok) await poolJson(`/invoices/${id}/settle`, { method: "POST", body: JSON.stringify({ txHash: s.hash }) });
  const out = s.ok ? await waitForPayout(id).then((o) => ({ ...o, seconds: (Date.now() - paidAt) / 1000 })) : null;
  const businessInTx = s.ok ? ((await rawTransaction(d, s.hash))?.text.includes(biz.publicKey()) ?? true) : true;
  record({
    step: "Pay an invoice from a public balance",
    what: `pay_invoice 2 ${a.code}; the pool service pays the business`,
    ok: s.ok && !!out && !businessInTx,
    tx: s.hash,
    result: out ? `business address in the payment: ${businessInTx ? "yes" : "no"}; paid out by confidential transfer ${out.seconds.toFixed(0)} s after the payment (tx ${out.tx})` : String(s.error),
  });
}

// 5-7. Hidden balance: private send, invoice from the hidden balance, withdraw.
const keysP = confidentialKeys(payer, a.ctoken);
const engP = new StateEngine({ client, store: new MemoryStore(), keys: keysP, address: payer.publicKey(), fromLedger: a.syncFromLedger });
const signerP = signerFor(payer, d);
{
  // Hide your own money: public balance -> hidden balance, then spendable.
  const t = Date.now();
  const dep = await submitDeposit(client, signerP, payer.publicKey(), payer.publicKey(), U(5));
  await engP.sync();
  const m = await submitMerge(client, signerP, payer.publicKey());
  const st = await engP.sync();
  record({
    step: "Hide your own money",
    what: `deposit 5 ${a.code} from the account's public balance into its hidden balance, then make it spendable`,
    ok: st.spendable.v === U(5),
    tx: m.hash,
    seconds: (Date.now() - t) / 1000,
    result: `the deposit (tx ${dep.hash}) shows the 5 ${a.code} moved in, as it must; the decrypted spendable balance is ${fmt(st.spendable.v)} ${a.code}`,
  });
}
const prover = new CircuitProver(loadCircuit("transfer"));
const startLedger = await (await fetch(d.rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }) })).json().then((j) => j.result.sequence as number);
const me = (await client.confidentialBalance(payer.publicKey()))!;
const kAudS = await client.auditorKey(me.auditorId);

async function privateSend(to: string, units: bigint) {
  const rec = (await client.confidentialBalance(to))!;
  const kAudR = await client.auditorKey(rec.auditorId);
  const { v, r } = await engP.spendableForProof();
  const w = buildTransferWitness({ keys: keysP, v, r, amount: units, pvkB: rec.viewingPublicKey, kAudR, kAudS });
  const t = Date.now();
  const { proof } = await prover.prove(w.inputs);
  const sent = await submitTransfer(client, signerP, payer.publicKey(), to, w, proof);
  await engP.setSpendable(w.next);
  return { hash: sent.hash, seconds: (Date.now() - t) / 1000, balanceAfter: v - units };
}

const sendUnits = U(1.2345678);
const sendTx = await privateSend(biz.publicKey(), sendUnits);
{
  const found = await scan(sendTx.hash, sendUnits);
  const bal = await scan(sendTx.hash, sendTx.balanceAfter);
  record({
    step: "Send privately",
    what: `confidential transfer of 1.2345678 ${a.code}, proof made locally`,
    ok: found.length === 0 && bal.length === 0,
    tx: sendTx.hash,
    seconds: sendTx.seconds,
    amountInTx: found,
    result: `amount found in the transaction: ${found.length ? found.join(", ") : "no"}; sender's new balance found: ${bal.length ? "yes" : "no"}`,
  });
}

{
  const inv = await poolJson("/invoices", { method: "POST", body: JSON.stringify({ business: biz.publicKey(), asset: a.code, amount: "0.75", label: "Proof run, hidden" }) });
  const id = inv.body.id as string;
  const units = U(0.75);
  const sent = await privateSend(d.pool, units);
  const paidAt = Date.now();
  const msg = `Hushfold: my confidential transfer ${sent.hash} pays invoice ${id}`;
  const note = await poolJson(`/invoices/${id}/paid-privately`, { method: "POST", body: JSON.stringify({ txHash: sent.hash, signature: sep53(payer, msg) }) });
  const out = note.status < 300 ? await waitForPayout(id).then((o) => ({ ...o, seconds: (Date.now() - paidAt) / 1000 })) : null;
  const raw = await rawTransaction(d, sent.hash);
  const found = raw ? findAmount(raw, units) : ["not retrievable"];
  const leaks = raw ? [id, biz.publicKey()].filter((x) => raw.text.includes(x)) : [];
  record({
    step: "Pay an invoice from a hidden balance",
    what: `confidential transfer of 0.75 ${a.code} to the pool, plus a signed note to the pool service`,
    ok: !!out && found.length === 0 && leaks.length === 0,
    tx: sent.hash,
    amountInTx: found,
    result: out
      ? `amount, invoice or business in the payment: ${found.length || leaks.length ? [...found, ...leaks].join(", ") : "none"}; business paid by confidential transfer ${out.seconds.toFixed(0)} s after the payment (tx ${out.tx})`
      : `pool service answered ${note.status}: ${JSON.stringify(note.body)}`,
  });
}

{
  const units = U(0.5);
  const { v, r } = await engP.spendableForProof();
  const w = buildWithdrawWitness({ keys: keysP, v, r, amount: units, kAudS });
  const wp = new CircuitProver(loadCircuit("withdraw"));
  const t = Date.now();
  const { proof } = await wp.prove(w.inputs);
  const s = await submitWithdraw(client, signerP, payer.publicKey(), payer.publicKey(), units, w, proof);
  await engP.setSpendable(w.next);
  await wp.destroy();
  const bal = await scan(s.hash, v - units);
  record({
    step: "Withdraw to a public balance",
    what: `confidential withdraw of 0.5 ${a.code}`,
    ok: bal.length === 0,
    tx: s.hash,
    seconds: (Date.now() - t) / 1000,
    result: `the amount withdrawn is public, as it must be; the balance left found in the transaction: ${bal.length ? "yes" : "no"}`,
  });
}
await prover.destroy();

// 8-9. Receipt and auditor, on the private send.
{
  const { events } = await hybridFetchEvents(client, undefined, { fromLedger: startLedger });
  const ev = (events as ConfidentialEvent[]).find((e): e is TransferEvent => e.type === "transfer" && e.txHash === sendTx.hash);
  if (!ev) throw new Error("private send event not found");
  const circuitsDir = path.join(root, "operator", "node_modules", "stellar-confidential-token-sdk", "circuits", "disclosure");
  const circuit = JSON.parse(fs.readFileSync(path.join(circuitsDir, "disclose_recipient.json"), "utf8"));
  const vk = JSON.parse(fs.readFileSync(path.join(circuitsDir, "disclose_recipient.vk.json"), "utf8")) as { vkBase64: string };
  const pinnedVk = new Uint8Array(Buffer.from(vk.vkBase64, "base64"));
  const dp = proverFromArtifact(circuit, { zk: true });
  const verifier = generateRecipientKeys();
  const request = newDisclosureRequest(verifier);
  const t = Date.now();
  const bundle = await proveRecipientDisclosure({ keys: confidentialKeys(biz, a.ctoken), event: ev, request, prover: dp });
  let result: string;
  let ok = false;
  try {
    const v = await verifyDisclosure({ client, bundle, request, keys: verifier, prover: dp, pinnedVk });
    ok = BigInt(v.amount) === sendUnits;
    result = `verifier with no account confirmed ${fmt(BigInt(v.amount))} ${a.code} for this one payment`;
  } catch (e) {
    result = e instanceof DisclosureVerifyError ? `refused at ${e.stage}` : String(e);
  }
  await dp.destroy();
  record({ step: "Prove one payment with a receipt", what: "the business proves the private send's amount to one verifier", ok, tx: sendTx.hash, seconds: (Date.now() - t) / 1000, result });

  const rk = auditTransfer(randomScalar(), ev);
  const randomReads = rk.channelsAgree && rk.amount === sendUnits;
  if (auditorSecret !== null) {
    const au = auditTransfer(auditorSecret, ev);
    const reads = au.channelsAgree && au.amount === sendUnits;
    record({ step: "The business's auditor reads it", what: "auditor key for auditor id 1, then a random key", ok: reads && !randomReads, tx: sendTx.hash, result: `auditor key: ${reads ? fmt(au.amount!) + " " + a.code : "cannot read"}; random key: ${randomReads ? "reads it" : "cannot read"}` });
  }
}

// 10. Someone who never signs up takes a held payment out as plain tokens.
{
  const p = await call(d, payer, a.inbox, "pay", [addr(payer.publicKey()), addr(leaver.publicKey()), i128(U(0.4))]);
  const s = await call(d, leaver, a.inbox, "withdraw_pending", [addr(leaver.publicKey()), addr(leaver.publicKey())]);
  const want = U(0.4) - (U(0.4) * 25n) / 10_000n;
  const raw = s.ok ? await rawTransaction(d, s.hash) : null;
  const seen = raw ? findAmount(raw, want) : [];
  record({
    step: "Take a held payment out as plain tokens",
    what: "pay 0.4 to an account that never registers, which then calls withdraw_pending",
    ok: p.ok && s.ok && seen.length > 0,
    tx: s.hash,
    result: s.ok ? `the transaction pays out ${seen.length ? fmt(want) : "an amount we could not find"} ${a.code} as a plain payment (held by tx ${p.hash})` : String(s.error),
  });
}

// 11. Use it with no XLM: the service opens the account and pays every fee.
{
  const HORIZON = "https://horizon-testnet.stellar.org";
  const xlmOf = async (g: string) => {
    const r = await fetch(`${HORIZON}/accounts/${g}`);
    return r.ok ? ((await r.json()) as { balances: { asset_type: string; balance: string }[] }).balances.find((b) => b.asset_type === "native")!.balance : "no account";
  };
  const feeBy = async (hash: string) => {
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`${HORIZON}/transactions/${hash}`);
      if (r.ok) return ((await r.json()) as { fee_account: string }).fee_account;
      await sleep(1500);
    }
    return "unknown";
  };
  const info = (await poolJson("/sponsor")).body as { sponsor: string | null };
  const zero = Keypair.random();
  const sponsored = {
    publicKey: zero.publicKey(),
    async sign(x: string) {
      const inner = TransactionBuilder.fromXDR(x, d.networkPassphrase) as Transaction;
      inner.sign(zero);
      const r = await poolJson("/sponsor", { method: "POST", body: JSON.stringify({ xdr: inner.toXDR() }) });
      if (r.status !== 200) throw new Error(`sponsor refused: ${String(r.body.error)}`);
      return String(r.body.xdr);
    },
  };
  try {
    if (!info.sponsor) throw new Error("the service has no fee sponsor (SPONSOR_SECRET)");
    const open = await poolJson("/sponsor/account", { method: "POST", body: JSON.stringify({ address: zero.publicKey() }) });
    if (open.status !== 200) throw new Error(`open account: ${String(open.body.error)}`);
    const opened = TransactionBuilder.fromXDR(String(open.body.xdr), d.networkPassphrase) as Transaction;
    opened.sign(zero);
    const server = new rpc.Server(d.rpcUrl);
    const sent = await server.sendTransaction(opened);
    for (let i = 0; i < 30 && (await server.getTransaction(sent.hash)).status === "NOT_FOUND"; i++) await sleep(1000);
    const startXlm = await xlmOf(zero.publicKey());
    const keys = confidentialKeys(zero, a.ctoken);
    const rw = buildRegisterWitness(keys, zero.publicKey());
    const rp = new CircuitProver(loadCircuit("register"));
    const reg = await submitRegister(client, sponsored, zero.publicKey(), d.defaultAuditorId, rw, (await rp.prove(rw.inputs)).proof);
    await rp.destroy();
    const paid = await call(d, payer, a.inbox, "pay", [addr(payer.publicKey()), addr(zero.publicKey()), i128(U(2))]);
    const merged = await submitMerge(client, sponsored, zero.publicKey());
    const engine = new StateEngine({ client, store: new MemoryStore(), keys, address: zero.publicKey(), fromLedger: a.syncFromLedger });
    await engine.sync();
    const me = await client.confidentialBalance(zero.publicKey());
    const rec = await client.confidentialBalance(payer.publicKey());
    const [kAudR, kAudS] = await Promise.all([client.auditorKey(rec!.auditorId), client.auditorKey(me!.auditorId)]);
    const { v, r } = await engine.spendableForProof();
    const tw = buildTransferWitness({ keys, v, r, amount: U(0.5), pvkB: rec!.viewingPublicKey, kAudR, kAudS });
    const tp = new CircuitProver(loadCircuit("transfer"));
    const send = await submitTransfer(client, sponsored, zero.publicKey(), payer.publicKey(), tw, (await tp.prove(tw.inputs)).proof);
    await tp.destroy();
    const payers = await Promise.all([reg.hash, merged.hash, send.hash].map(feeBy));
    const allBySponsor = payers.every((p) => p === info.sponsor);
    const endXlm = await xlmOf(zero.publicKey());
    record({
      step: "Use it with no XLM",
      what: "the service opens a new account with 0 XLM; it registers, is paid 2 XLM through the inbox, makes it spendable and sends 0.5 privately",
      ok: paid.ok && allBySponsor && Number(startXlm) === 0 && Number(endXlm) === 0,
      tx: send.hash,
      result: `XLM in the account: ${startXlm} before, ${endXlm} after; register, merge and private send fees paid by ${allBySponsor ? "the Hushfold sponsor" : payers.join(", ")}`,
      amountInTx: await scan(send.hash, U(0.5)),
    });
  } catch (e) {
    record({ step: "Use it with no XLM", what: "sponsored account and fees", ok: false, result: e instanceof Error ? e.message : String(e) });
  }
}

// -------------------------------------------------------------- report ---
const ranAt = new Date().toISOString();
const outDir = path.join(root, "bench", "results");
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `proof-${a.code}-${ranAt.replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(
  out,
  JSON.stringify({ ranAt, network: d.network, asset: a.code, inbox: a.inbox, service: POOL, accounts: { payer: payer.publicKey(), business: biz.publicKey(), newcomer: newcomer.publicKey(), leaver: leaver.publicKey() }, sponsor: (await poolJson("/sponsor")).body.sponsor, steps }, null, 1),
);
console.log(`\n${steps.filter((s) => s.ok).length} of ${steps.length} steps passed. Wrote ${path.relative(root, out)}`);
process.exit(steps.every((s) => s.ok) ? 0 : 1);
