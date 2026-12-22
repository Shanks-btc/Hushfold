/**
 * Live attack suite: tries to break Hushfold on testnet and reports whether
 * each attack was refused.
 *
 *   npm run attack
 *
 * Needs the bench accounts (run `npm run bench` once), the pool service
 * running on POOL_SERVICE_URL (default http://localhost:3000/api, the app's own API; use https://hushfold.vercel.app/api for the live one) for the
 * service attacks, and optionally data/attack-cctp.json, a fresh attested
 * CCTP message to the current USDC inbox, for the cross-chain attacks.
 * Results go to bench/results/attacks-<time>.json and are printed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  DisclosureVerifyError,
  generateRecipientKeys,
  hybridFetchEvents,
  newDisclosureRequest,
  proveRecipientDisclosure,
  proverFromArtifact,
  sep53Payload,
  verifyDisclosure,
  type ConfidentialEvent,
  type DisclosureBundle,
  type TransferEvent,
} from "stellar-confidential-token-sdk";
import { assetOf, call, chainClient, confidentialKeys, loadDeployment, type Sent } from "./lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const dataDir = path.join(root, "operator", "data");
const d = loadDeployment();
const usdc = assetOf(d, "USDC");
const xlm = assetOf(d, "XLM");
const POOL = process.env.POOL_SERVICE_URL ?? "http://localhost:3000/api";
const addr = (a: string) => nativeToScVal(a, { type: "address" });
const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });

interface Result {
  attack: string;
  how: string;
  refused: boolean;
  evidence: string;
  tx?: string;
}
const results: Result[] = [];
const record = (r: Result) => {
  results.push(r);
  console.log(`${r.refused ? "REFUSED" : "NOT REFUSED"}  ${r.attack}\n          ${r.evidence}`);
};
const view = async (contract: string, fn: string, args: Parameters<typeof call>[4], who: Keypair) => {
  const { rpc, TransactionBuilder, Contract, scValToNative } = await import("@stellar/stellar-sdk");
  const server = new rpc.Server(d.rpcUrl);
  const tx = new TransactionBuilder(await server.getAccount(who.publicKey()), { fee: "100", networkPassphrase: d.networkPassphrase })
    .addOperation(new Contract(contract).call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  return "result" in sim && sim.result ? scValToNative(sim.result.retval) : null;
};
const fund = async (kp: Keypair) => {
  await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
};

const bench = JSON.parse(fs.readFileSync(path.join(dataDir, "bench-accounts.json"), "utf8")) as { a: string; b: string };
const payer = Keypair.fromSecret(bench.a); // registered, holds XLM
const attacker = Keypair.random();
const victim = Keypair.random(); // never registers
await Promise.all([fund(attacker), fund(victim)]);
console.log(`attacker ${attacker.publicKey()}\nvictim   ${victim.publicKey()} (never registers)\n`);

// 1. Spend someone else's money through the inbox.
{
  const r = await call(d, attacker, xlm.inbox, "pay", [addr(payer.publicKey()), addr(attacker.publicKey()), i128(10_000_000n)]);
  record({
    attack: "Pay out of someone else's account",
    how: "attacker signs inbox.pay(from = another account, to = attacker, 1 XLM)",
    refused: !r.ok,
    evidence: r.ok ? `went through: ${r.hash}` : `refused: ${r.error}${r.hash ? ` (tx ${r.hash})` : ""}`,
    tx: r.hash || undefined,
  });
}

// 2-3. A payment held for someone who has not registered.
const held: Sent = await call(d, payer, xlm.inbox, "pay", [addr(payer.publicKey()), addr(victim.publicKey()), i128(5_000_000n)]);
const pendingBefore = BigInt((await view(xlm.inbox, "pending", [addr(victim.publicKey())], payer)) ?? 0);
console.log(`setup: paid 0.5 XLM to the unregistered victim (${held.hash.slice(0, 12)}…), pending ${pendingBefore}\n`);
{
  const r = await call(d, attacker, xlm.inbox, "withdraw_pending", [addr(victim.publicKey()), addr(attacker.publicKey())]);
  const after = BigInt((await view(xlm.inbox, "pending", [addr(victim.publicKey())], payer)) ?? 0);
  record({
    attack: "Take a payment that is waiting for someone else",
    how: "attacker signs inbox.withdraw_pending(recipient = victim, to = attacker)",
    refused: !r.ok && after === pendingBefore,
    evidence: `${r.ok ? `went through: ${r.hash}` : `refused: ${r.error}${r.hash ? ` (tx ${r.hash})` : ""}`}; victim's pending ${pendingBefore} -> ${after}`,
    tx: r.hash || undefined,
  });
}
{
  const r = await call(d, attacker, xlm.inbox, "claim", [addr(attacker.publicKey())]);
  const after = BigInt((await view(xlm.inbox, "pending", [addr(victim.publicKey())], payer)) ?? 0);
  record({
    attack: "Claim someone else's waiting payment into your own balance",
    how: "attacker calls inbox.claim(attacker) hoping to receive the victim's credit",
    refused: !r.ok && after === pendingBefore,
    evidence: `${r.ok ? `went through: ${r.hash}` : `refused: ${r.error}`}; victim's pending unchanged at ${after}`,
  });
}

// 4-6. Cross-chain: forged message, front-run, replay.
const cctpFile = path.join(dataDir, "attack-cctp.json");
if (fs.existsSync(cctpFile)) {
  const { message, attestation } = JSON.parse(fs.readFileSync(cctpFile, "utf8")) as { message: string; attestation: string };
  const msg = Buffer.from(message, "hex");
  const att = Buffer.from(attestation, "hex");
  const bytes = (b: Buffer) => nativeToScVal(b);
  const hookAt = 148 + 228 + 32;
  const fwdLen = msg.readUInt32BE(148 + 228 + 28);
  const payloadAt = hookAt + fwdLen;
  const nonce = nativeToScVal(msg.subarray(12, 44));
  const used = await view(usdc.inbox, "is_credited", [nonce], attacker);
  if (used) {
    console.log("(data/attack-cctp.json was already credited by an earlier run: burn a fresh message to repeat the cross-chain attacks)\n");
  } else {

  // Circle's forwarder is permissionless: mint the message to the inbox without crediting anyone.
  const fr = await call(d, attacker, d.cctp.forwarder, "mint_and_forward", [bytes(msg), bytes(att)]);
  console.log(`setup: attacker minted the message through Circle's forwarder directly (${fr.ok ? fr.hash.slice(0, 12) + "…" : fr.error})\n`);

  // Forged: same message (nonce already used), recipient swapped for the attacker, Circle's real signatures.
  const forged = Buffer.from(msg);
  Buffer.from(attacker.publicKey(), "utf8").copy(forged, payloadAt);
  const f = await call(d, attacker, usdc.inbox, "relay", [bytes(forged), bytes(att)]);
  record({
    attack: "Redirect a cross-chain payment to yourself",
    how: "relay the real message with the recipient swapped for the attacker, reusing Circle's real attestation",
    refused: !f.ok,
    evidence: f.ok ? `went through: ${f.hash}` : `refused: ${f.error} (13 = BadAttestation)`,
  });
  const fake = Buffer.alloc(att.length, 7);
  const g = await call(d, attacker, usdc.inbox, "relay", [bytes(forged), bytes(fake)]);
  record({
    attack: "Relay a cross-chain message with a made-up attestation",
    how: "same forged message, attestation bytes replaced",
    refused: !g.ok,
    evidence: g.ok ? `went through: ${g.hash}` : `refused: ${g.error}`,
  });

  const honest = await call(d, attacker, usdc.inbox, "relay", [bytes(msg), bytes(att)]);
  record({
    attack: "Front-run: mint through Circle's forwarder so the payee is never credited",
    how: "after the forwarder mint above, an honest relay of the real message",
    refused: honest.ok,
    evidence: honest.ok ? `the inbox verified Circle's attestation itself and credited the real payee: ${honest.hash}` : `honest relay failed: ${honest.error}`,
    tx: honest.hash,
  });
  const replay = await call(d, attacker, usdc.inbox, "relay", [bytes(msg), bytes(att)]);
  record({
    attack: "Replay a cross-chain payment to be credited twice",
    how: "relay the same attested message again",
    refused: !replay.ok,
    evidence: replay.ok ? `went through: ${replay.hash}` : `refused: ${replay.error} (12 = AlreadyCredited)`,
  });
  }
} else {
  console.log("(no data/attack-cctp.json: cross-chain attacks skipped)\n");
}

// 7-8. Pool service.
const sep53 = (kp: Keypair, m: string) => kp.sign(Buffer.from(sep53Payload(new TextEncoder().encode(m)))).toString("base64");
try {
  const health = await fetch(`${POOL}/health`);
  if (!health.ok) throw new Error(`pool service answered ${health.status}`);
  // Someone's real confidential payment to the pool (USDC, from the browser run), claimed for the attacker's own invoice.
  const victimTx = process.env.VICTIM_PRIVATE_TX ?? "dabd3a2427eae3ddc055fd38ceffc1f1d71db45b0fde66bc8165bcc05ba25b09";
  const inv = (await (
    await fetch(`${POOL}/invoices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business: attacker.publicKey(), asset: "USDC", amount: "0.4" }) })
  ).json()) as { id: string };
  const msg = `Hushfold: my confidential transfer ${victimTx} pays invoice ${inv.id}`;
  const r = await fetch(`${POOL}/invoices/${inv.id}/paid-privately`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ txHash: victimTx, signature: sep53(attacker, msg) }),
  });
  const j = (await r.json()) as { error?: string; status?: string };
  record({
    attack: "Point someone else's private payment at your own invoice",
    how: "attacker creates an invoice, then submits another account's confidential payment to the pool as payment for it",
    refused: !r.ok,
    evidence: r.ok ? `accepted: invoice ${j.status}` : `refused (${r.status}): ${j.error}`,
  });

  const business = process.env.BUSINESS ?? "GD3ZFJWIU5A24KW6WBI536E4BGVTEYUMFDRS7HR5GNLLGJ7QGIPLGETU";
  const ts = Math.floor(Date.now() / 1000);
  const l = await fetch(`${POOL}/invoices?business=${business}&ts=${ts}&sig=${encodeURIComponent(sep53(attacker, `Hushfold: list my invoices at ${ts}`))}`);
  record({
    attack: "Read another business's invoices",
    how: "ask the pool service for a business's invoice list, signed with the attacker's key",
    refused: !l.ok,
    evidence: l.ok ? "list returned" : `refused (${l.status}): ${((await l.json()) as { error?: string }).error}`,
  });

  // Someone else's real InvoicePaid transaction, offered as payment for the attacker's own invoice.
  const proofs = fs.readdirSync(path.join(root, "bench", "results")).filter((f) => f.startsWith("proof-")).sort();
  const lastProof = proofs.length ? JSON.parse(fs.readFileSync(path.join(root, "bench", "results", proofs.at(-1)!), "utf8")) : null;
  const paidTx = lastProof?.steps.find((x: { step: string }) => x.step === "Pay an invoice from a public balance")?.tx as string | undefined;
  if (paidTx) {
    const mine = (await (
      await fetch(`${POOL}/invoices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business: attacker.publicKey(), asset: "XLM", amount: "2" }) })
    ).json()) as { id: string };
    const r2 = await fetch(`${POOL}/invoices/${mine.id}/settle`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txHash: paidTx }) });
    const j2 = (await r2.json()) as { error?: string; status?: string };
    const after = (await (await fetch(`${POOL}/invoices/${mine.id}`)).json()) as { status: string };
    record({
      attack: "Claim another invoice's payment as yours",
      how: "attacker creates an invoice, then settles it with a transaction that paid a different invoice",
      refused: !r2.ok && after.status === "open",
      evidence: r2.ok ? `accepted: ${j2.status}` : `refused (${r2.status}): ${j2.error}; the attacker's invoice is still ${after.status}`,
    });
  }

  // Race the payout: one real invoice payment, several settle requests at the same moment.
  {
    const business = Keypair.fromSecret(bench.b); // registered for XLM
    const inv = (await (
      await fetch(`${POOL}/invoices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business: business.publicKey(), asset: "XLM", amount: "0.3" }) })
    ).json()) as { id: string };
    const paid = await call(d, payer, xlm.inbox, "pay_invoice", [addr(payer.publicKey()), xdr.ScVal.scvBytes(Buffer.from(inv.id, "hex")), i128(3_000_000n)]);
    const settleOnce = () =>
      fetch(`${POOL}/invoices/${inv.id}/settle`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txHash: paid.hash }) })
        .then((r) => r.json() as Promise<{ status?: string; payout?: { tx: string }; error?: string }>)
        .catch((e) => ({ error: String(e) }) as { status?: string; payout?: { tx: string }; error?: string });
    const answers = await Promise.all([settleOnce(), settleOnce(), settleOnce(), settleOnce()]);
    let final = (await (await fetch(`${POOL}/invoices/${inv.id}`)).json()) as { status: string; payout?: { tx: string } };
    for (let i = 0; i < 20 && final.status !== "paid_out"; i++) {
      await new Promise((ok) => setTimeout(ok, 3000));
      final = (await (await fetch(`${POOL}/invoices/${inv.id}`)).json()) as typeof final;
    }
    const payouts = new Set([...answers.map((a) => a.payout?.tx), final.payout?.tx].filter(Boolean));
    record({
      attack: "Get an invoice paid out twice by racing the service",
      how: "pay one invoice, then send four settle requests at the same moment",
      refused: paid.ok && final.status === "paid_out" && payouts.size === 1,
      evidence: `invoice ${final.status}; distinct payout transactions: ${payouts.size} (${[...payouts].map((t) => t!.slice(0, 12)).join(", ")})`,
      tx: final.payout?.tx,
    });
  }
} catch (e) {
  console.log(`(pool service not reachable at ${POOL}: service attacks skipped: ${e instanceof Error ? e.message : e})\n`);
}

// 9-10. Receipts.
{
  const client = chainClient(d, xlm);
  const B = Keypair.fromSecret(bench.b);
  const { events } = await hybridFetchEvents(client, undefined, { fromLedger: xlm.syncFromLedger });
  const ev = (events as ConfidentialEvent[]).filter((e): e is TransferEvent => e.type === "transfer" && e.to === B.publicKey()).pop();
  if (ev) {
    const circuitsDir = path.join(root, "operator", "node_modules", "stellar-confidential-token-sdk", "circuits", "disclosure");
    const circuit = JSON.parse(fs.readFileSync(path.join(circuitsDir, "disclose_recipient.json"), "utf8"));
    const vk = JSON.parse(fs.readFileSync(path.join(circuitsDir, "disclose_recipient.vk.json"), "utf8")) as { vkBase64: string };
    const pinnedVk = new Uint8Array(Buffer.from(vk.vkBase64, "base64"));
    const prover = proverFromArtifact(circuit, { zk: true });
    const verifier = generateRecipientKeys();
    const request = newDisclosureRequest(verifier);
    const bundle = await proveRecipientDisclosure({ keys: confidentialKeys(B, xlm.ctoken), event: ev, request, prover });
    const check = async (b: DisclosureBundle, keys = verifier, req = request) => {
      try {
        const v = await verifyDisclosure({ client, bundle: b, request: req, keys, prover, pinnedVk });
        return `accepted: ${v.amount} units`;
      } catch (e) {
        return e instanceof DisclosureVerifyError ? `refused at ${e.stage}` : `refused: ${e instanceof Error ? e.message.slice(0, 80) : e}`;
      }
    };
    const honest = await check(bundle);
    const p = Buffer.from(bundle.proof.replace(/^0x/, ""), "hex");
    p[100] = p[100]! ^ 1;
    const tampered = await check({ ...bundle, proof: "0x" + p.toString("hex") });
    record({
      attack: "Alter a payment receipt",
      how: "flip one bit of a genuine receipt's proof",
      refused: tampered.startsWith("refused") && honest.startsWith("accepted"),
      evidence: `genuine receipt ${honest}; altered receipt ${tampered}`,
    });
    const other = generateRecipientKeys();
    const otherReq = newDisclosureRequest(other);
    const stolen = await check(bundle, other, otherReq);
    record({
      attack: "Reuse a receipt made for someone else",
      how: "a second verifier checks a receipt that was made for the first",
      refused: stolen.startsWith("refused"),
      evidence: `second verifier: ${stolen}`,
    });
    await prover.destroy();
  }
}

const outDir = path.join(root, "bench", "results");
fs.mkdirSync(outDir, { recursive: true });
const ranAt = new Date().toISOString();
const out = path.join(outDir, `attacks-${ranAt.replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(out, JSON.stringify({ ranAt, network: d.network, attacker: attacker.publicKey(), victim: victim.publicKey(), results }, null, 1));
console.log(`\n${results.filter((r) => r.refused).length} of ${results.length} attacks refused. Wrote ${path.relative(root, out)}`);
void StrKey;
