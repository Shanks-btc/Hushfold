/**
 * Hushfold from the command line: the same confidential wallet as the web app.
 *
 *   npm run hushfold -- <command> [args] [--wallet name] [--asset USDC|EURC|XLM]
 *
 *   new                     make a testnet account (Friendbot, USDC and EURC trustlines)
 *   address                 show this wallet's Stellar address
 *   balance                 public and hidden balances, every asset (decrypted locally)
 *   register [--auditor N]  open a hidden balance for --asset (proof made locally)
 *   hide <amount>           public balance -> hidden balance, spendable at once
 *   send <G...> <amount>    private send: the amount is hidden on chain
 *   withdraw <amount>       hidden balance -> public balance
 *   pay <G...> <amount>     pay anyone through the inbox, from your public balance
 *   merge                   make received hidden funds spendable
 *   claim                   move payments the inbox held for you into your hidden balance
 *   request                 (as a verifier) make a request code for a receipt
 *   receipt <tx> <request>  prove the amount of one payment you received, to that verifier only
 *   check <receipt>         (as the verifier) check a receipt against the chain
 *
 * The wallet key lives in operator/data/wallets/<name>.json (default "default"),
 * readable only by you, or comes from SECRET=S... in the environment.
 * Request and receipt codes are the same as the web app's Prove page.
 * Testnet only.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Address, Asset as StellarAsset, Keypair, Operation, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import {
  CircuitProver,
  DisclosureVerifyError,
  MemoryStore,
  StateEngine,
  buildTransferWitness,
  buildWithdrawWitness,
  generateRecipientKeys,
  hybridFetchEvents,
  newDisclosureRequest,
  proveRecipientDisclosure,
  proverFromArtifact,
  submitDeposit,
  submitMerge,
  submitTransfer,
  submitWithdraw,
  verifyDisclosure,
  type ConfidentialEvent,
  type DisclosureRequest,
  type TransferEvent,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { amount as fmt, assetOf, call, chainClient, confidentialKeys, ensureRegistered, loadDeployment, rpcServer, signerFor, type Asset } from "./lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const d = loadDeployment();

// ------------------------------------------------------------------ args ---
const argv = process.argv.slice(2);
const flags: Record<string, string> = {};
const args: string[] = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i]!.startsWith("--")) flags[argv[i]!.slice(2)] = argv[++i] ?? "";
  else args.push(argv[i]!);
}
const [cmd, ...rest] = args;
const walletName = flags.wallet ?? "default";
if (!/^[\w-]{1,40}$/.test(walletName)) fail("--wallet must be letters, digits, - or _");
const walletDir = path.join(root, "data", "wallets");
const walletFile = path.join(walletDir, `${walletName}.json`);
const verifierFile = path.join(walletDir, `${walletName}.verifier.json`);

function fail(msg: string): never {
  console.error(`error: ${msg}`);
  process.exit(1);
}
function units(s: string | undefined): bigint {
  if (!s || !/^\d+(\.\d{1,7})?$/.test(s)) fail(`amount must be a number with up to 7 decimals, got "${s ?? ""}"`);
  const [w, f = ""] = s.split(".");
  return BigInt(w!) * 10_000_000n + BigInt(f.padEnd(7, "0"));
}
function address(s: string | undefined): string {
  if (!s || !/^G[A-Z2-7]{55}$/.test(s)) fail(`expected a G... address, got "${s ?? ""}"`);
  return s;
}
const enc = (prefix: string, o: unknown) => prefix + Buffer.from(JSON.stringify(o)).toString("base64url");
function dec<T>(prefix: string, code: string | undefined): T {
  const t = (code ?? "").trim();
  if (!t.startsWith(prefix)) fail(`that is not a ${prefix.replace(":", "")} code`);
  return JSON.parse(Buffer.from(t.slice(prefix.length), "base64url").toString("utf8")) as T;
}
const tx = (h: string) => `${h}  https://stellar.expert/explorer/testnet/tx/${h}`;

function wallet(): Keypair {
  if (process.env.SECRET) return Keypair.fromSecret(process.env.SECRET);
  if (!fs.existsSync(walletFile)) fail(`no wallet "${walletName}" yet: run \`npm run hushfold -- new${walletName === "default" ? "" : ` --wallet ${walletName}`}\``);
  return Keypair.fromSecret((JSON.parse(fs.readFileSync(walletFile, "utf8")) as { secret: string }).secret);
}
function asset(): Asset {
  return assetOf(d, (flags.asset ?? "XLM").toUpperCase());
}
async function engineFor(kp: Keypair, a: Asset) {
  const client = chainClient(d, a);
  const engine = new StateEngine({ client, store: new MemoryStore(), keys: confidentialKeys(kp, a.ctoken), address: kp.publicKey(), fromLedger: a.syncFromLedger });
  return { client, engine, state: await engine.sync() };
}
async function needRegistered(kp: Keypair, a: Asset) {
  const r = await chainClient(d, a).confidentialBalance(kp.publicKey());
  if (!r) fail(`no hidden ${a.code} balance yet: run \`npm run hushfold -- register --asset ${a.code}\``);
  return r;
}

// -------------------------------------------------------------- commands ---
async function cmdNew() {
  if (fs.existsSync(walletFile)) fail(`wallet "${walletName}" already exists (${path.relative(process.cwd(), walletFile)})`);
  const kp = Keypair.random();
  const fb = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!fb.ok) fail(`Friendbot answered ${fb.status}`);
  const s = rpcServer(d);
  const source = await s.getAccount(kp.publicKey());
  let b = new TransactionBuilder(source, { fee: "1000", networkPassphrase: d.networkPassphrase });
  for (const a of d.assets.filter((x) => x.issuer)) b = b.addOperation(Operation.changeTrust({ asset: new StellarAsset(a.code, a.issuer!) }));
  const t = b.setTimeout(60).build();
  t.sign(kp);
  const sent = await s.sendTransaction(t);
  for (let i = 0; i < 30 && (await s.getTransaction(sent.hash)).status === "NOT_FOUND"; i++) await new Promise((r) => setTimeout(r, 1000));
  fs.mkdirSync(walletDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(walletFile, JSON.stringify({ secret: kp.secret(), network: d.network, createdAt: new Date().toISOString() }), { mode: 0o600 });
  console.log(`New testnet wallet "${walletName}": ${kp.publicKey()}`);
  console.log(`Funded with 10,000 test XLM; USDC and EURC trustlines added (tx ${sent.hash.slice(0, 12)}…).`);
  console.log(`Key saved to ${path.relative(process.cwd(), walletFile)} (only you can read it).`);
  console.log(`Test USDC and EURC: https://faucet.circle.com (network "Stellar").`);
}

async function cmdBalance() {
  const kp = wallet();
  const acct = (await (await fetch(`${d.horizonUrl}/accounts/${kp.publicKey()}`)).json()) as { balances?: { asset_type: string; asset_code?: string; balance: string }[] };
  console.log(`${kp.publicKey()}\n`);
  console.log("asset   public          hidden spendable   hidden received");
  for (const a of d.assets) {
    const pub = acct.balances?.find((x) => (a.code === "XLM" ? x.asset_type === "native" : x.asset_code === a.code))?.balance ?? "no trustline";
    let hidden = "not registered";
    let recv = "";
    if (await chainClient(d, a).confidentialBalance(kp.publicKey())) {
      const { state } = await engineFor(kp, a);
      hidden = fmt(state.spendable.v);
      recv = fmt(state.receiving.v);
    }
    console.log(`${a.code.padEnd(8)}${pub.padEnd(16)}${hidden.padEnd(19)}${recv}`);
  }
  console.log("\nHidden balances are decrypted here, on this machine. On chain they are commitments.");
}

async function cmdRegister() {
  const kp = wallet();
  const a = asset();
  const auditor = flags.auditor ? Number(flags.auditor) : d.defaultAuditorId;
  const t0 = Date.now();
  const h = await ensureRegistered(d, a, kp, auditor);
  console.log(h ? `Registered for hidden ${a.code} with auditor ${auditor} in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${tx(h)}` : `Already registered for ${a.code}.`);
}

async function cmdHide() {
  const kp = wallet();
  const a = asset();
  const amt = units(rest[0]);
  await needRegistered(kp, a);
  const { client, engine } = await engineFor(kp, a);
  const signer = signerFor(kp, d);
  const dep = await submitDeposit(client, signer, kp.publicKey(), kp.publicKey(), amt);
  await engine.sync();
  const m = await submitMerge(client, signer, kp.publicKey());
  const st = await engine.sync();
  console.log(`Hid ${fmt(amt)} ${a.code}. Hidden spendable balance now ${fmt(st.spendable.v)} ${a.code}.`);
  console.log(`  deposit (amount moved in is public): ${tx(dep.hash)}\n  made spendable: ${tx(m.hash)}`);
}

async function cmdSend() {
  const kp = wallet();
  const a = asset();
  const to = address(rest[0]);
  const amt = units(rest[1]);
  const me = await needRegistered(kp, a);
  const { client, engine, state } = await engineFor(kp, a);
  const rec = await client.confidentialBalance(to);
  if (!rec) fail(`${to} has no hidden ${a.code} balance. Use \`pay\` instead: the inbox holds it for them.`);
  if (state.spendable.v < amt) fail(`hidden spendable balance is ${fmt(state.spendable.v)} ${a.code}${state.receiving.v ? ` (plus ${fmt(state.receiving.v)} received: run \`merge\` first)` : ""}`);
  const [kAudR, kAudS] = await Promise.all([client.auditorKey(rec.auditorId), client.auditorKey(me.auditorId)]);
  const { v, r } = await engine.spendableForProof();
  const w = buildTransferWitness({ keys: confidentialKeys(kp, a.ctoken), v, r, amount: amt, pvkB: rec.viewingPublicKey, kAudR, kAudS });
  const prover = new CircuitProver(loadCircuit("transfer"));
  const t0 = Date.now();
  const { proof } = await prover.prove(w.inputs);
  const sent = await submitTransfer(client, signerFor(kp, d), kp.publicKey(), to, w, proof);
  await prover.destroy();
  console.log(`Sent ${fmt(amt)} ${a.code} privately to ${to} in ${((Date.now() - t0) / 1000).toFixed(1)} s (proof made here).`);
  console.log(`  ${tx(sent.hash)}\n  On chain: sender and recipient are visible, the amount is not.`);
}

async function cmdWithdraw() {
  const kp = wallet();
  const a = asset();
  const amt = units(rest[0]);
  const me = await needRegistered(kp, a);
  const { client, engine, state } = await engineFor(kp, a);
  if (state.spendable.v < amt) fail(`hidden spendable balance is ${fmt(state.spendable.v)} ${a.code}`);
  const kAudS = await client.auditorKey(me.auditorId);
  const { v, r } = await engine.spendableForProof();
  const w = buildWithdrawWitness({ keys: confidentialKeys(kp, a.ctoken), v, r, amount: amt, kAudS });
  const prover = new CircuitProver(loadCircuit("withdraw"));
  const { proof } = await prover.prove(w.inputs);
  const s = await submitWithdraw(client, signerFor(kp, d), kp.publicKey(), kp.publicKey(), amt, w, proof);
  await prover.destroy();
  console.log(`Withdrew ${fmt(amt)} ${a.code} to your public balance (this amount is public): ${tx(s.hash)}`);
}

async function cmdPay() {
  const kp = wallet();
  const a = asset();
  const to = address(rest[0]);
  const amt = units(rest[1]);
  const s = await call(d, kp, a.inbox, "pay", [new Address(kp.publicKey()).toScVal(), new Address(to).toScVal(), nativeToScVal(amt, { type: "i128" })]);
  if (!s.ok) fail(`the inbox refused the payment: ${s.error}`);
  const fee = (amt * BigInt(a.feeBps)) / 10_000n;
  const registered = await chainClient(d, a).confidentialBalance(to);
  console.log(`Paid ${fmt(amt - fee)} ${a.code} to ${to} after the ${a.feeBps / 100}% fee: ${registered ? "it is in their hidden balance" : "the inbox holds it until they register"}.`);
  console.log(`  ${tx(s.hash)}`);
}

async function cmdClaim() {
  const kp = wallet();
  const a = asset();
  await needRegistered(kp, a);
  const s = await call(d, kp, a.inbox, "claim", [new Address(kp.publicKey()).toScVal()]);
  if (!s.ok) fail(String(s.error).includes("#2") ? `the inbox holds nothing for you in ${a.code}` : String(s.error));
  console.log(`Moved your held ${a.code} into your hidden balance: ${tx(s.hash)}`);
}

async function cmdRequest() {
  const keys = generateRecipientKeys();
  const request = newDisclosureRequest(keys);
  fs.mkdirSync(walletDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(verifierFile, JSON.stringify({ keys, request }, (_k, v) => (typeof v === "bigint" ? `${v}n` : v)), { mode: 0o600 });
  console.log("Send this request code to the person whose payment you want proven:\n");
  console.log(enc("pi-request:", request));
  console.log(`\nYour key to check the receipt is in ${path.relative(process.cwd(), verifierFile)}.`);
}

function disclosureArtifacts() {
  const dir = path.join(root, "node_modules", "stellar-confidential-token-sdk", "circuits", "disclosure");
  const circuit = JSON.parse(fs.readFileSync(path.join(dir, "disclose_recipient.json"), "utf8"));
  const vk = JSON.parse(fs.readFileSync(path.join(dir, "disclose_recipient.vk.json"), "utf8")) as { vkBase64: string };
  return { prover: proverFromArtifact(circuit, { zk: true }), pinnedVk: new Uint8Array(Buffer.from(vk.vkBase64, "base64")) };
}

async function cmdReceipt() {
  const kp = wallet();
  const hash = rest[0] ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) fail("receipt <txHash> <request code>");
  const request = dec<DisclosureRequest>("pi-request:", rest[1]);
  for (const a of d.assets) {
    const client = chainClient(d, a);
    const tx0 = await rpcServer(d).getTransaction(hash);
    if (tx0.status !== "SUCCESS") fail("transaction not found on testnet (or older than the RPC's week of history)");
    const { events } = await hybridFetchEvents(client, undefined, { fromLedger: tx0.ledger });
    const ev = (events as ConfidentialEvent[]).find((e): e is TransferEvent => e.type === "transfer" && e.txHash === hash);
    if (!ev) continue;
    if (ev.to !== kp.publicKey()) fail("this command proves payments you received; that transfer was not to this wallet");
    const { prover } = disclosureArtifacts();
    const bundle = await proveRecipientDisclosure({ keys: confidentialKeys(kp, a.ctoken), event: ev, request, prover });
    await prover.destroy();
    console.log(`Receipt for the ${a.code} payment in ${hash.slice(0, 12)}… (proves its amount to the requester only):\n`);
    console.log(enc("pi-receipt:", bundle));
    return;
  }
  fail("no confidential transfer in that transaction");
}

async function cmdCheck() {
  if (!fs.existsSync(verifierFile)) fail(`no request made with wallet "${walletName}": run \`request\` first`);
  const saved = JSON.parse(fs.readFileSync(verifierFile, "utf8"), (_k, v) => (typeof v === "string" && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v));
  const bundle = dec<Parameters<typeof verifyDisclosure>[0]["bundle"]>("pi-receipt:", rest[0]);
  const { prover, pinnedVk } = disclosureArtifacts();
  for (const a of d.assets) {
    try {
      const v = await verifyDisclosure({ client: chainClient(d, a), bundle, request: saved.request, keys: saved.keys, prover, pinnedVk });
      await prover.destroy();
      console.log(`Receipt verified against the chain: ${fmt(BigInt(v.amount))} ${a.code} in that payment.`);
      return;
    } catch (e) {
      if (e instanceof DisclosureVerifyError && e.stage === "resolve-event") continue;
      await prover.destroy();
      fail(`receipt refused${e instanceof DisclosureVerifyError ? ` at ${e.stage}` : `: ${e instanceof Error ? e.message : e}`}`);
    }
  }
  await prover.destroy();
  fail("the payment in that receipt was not found on testnet");
}

const commands: Record<string, () => Promise<void>> = {
  new: cmdNew,
  address: async () => console.log(wallet().publicKey()),
  balance: cmdBalance,
  register: cmdRegister,
  hide: cmdHide,
  send: cmdSend,
  withdraw: cmdWithdraw,
  pay: cmdPay,
  claim: cmdClaim,
  merge: async () => {
    const kp = wallet();
    const a = asset();
    await needRegistered(kp, a);
    const { client } = await engineFor(kp, a);
    const m = await submitMerge(client, signerFor(kp, d), kp.publicKey());
    console.log(`Received ${a.code} is now spendable: ${tx(m.hash)}`);
  },
  request: cmdRequest,
  receipt: cmdReceipt,
  check: cmdCheck,
};
if (!cmd || !commands[cmd]) {
  const doc = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]!.replace(/^\/\*\*\n/, "").replace(/^ \* ?/gm, "");
  console.log(doc.trim());
  process.exit(cmd ? 1 : 0);
}
await commands[cmd]!();
process.exit(0);
