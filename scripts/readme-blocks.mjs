#!/usr/bin/env node
/**
 * Writes the README's generated blocks from bench/results, so no number in
 * them is typed by hand:
 *
 *   <!-- measured:start --> ... <!-- measured:end -->   largest bench run
 *   <!-- proof:start -->    ... <!-- proof:end -->      newest proof run
 *   <!-- attacks:start -->  ... <!-- attacks:end -->    every attack, merged by name
 *
 *   node scripts/readme-blocks.mjs          rewrite README.md
 *   node scripts/readme-blocks.mjs --check  exit 1 if README.md is out of date
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "bench", "results");
const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
const load = (f) => JSON.parse(readFileSync(path.join(dir, f), "utf8"));
const TX = "https://stellar.expert/explorer/testnet/tx/";
const link = (h) => `[\`${h.slice(0, 8)}\`](${TX}${h})`;

// Largest bench run.
const bench = files
  .filter((f) => !f.startsWith("attacks-") && !f.startsWith("proof-") && !f.startsWith("market-") && !f.startsWith("sponsor-") && !f.startsWith("pool-"))
  .map((f) => ({ f, ...load(f) }))
  .sort((a, b) => b.summary.payments - a.summary.payments)[0];
const s = bench.summary;
const measured = [
  `${s.payments} confidential ${s.asset} payments on Stellar ${s.network} with random amounts, ${s.ranAt.slice(0, 10)} ([\`${bench.f}\`](bench/results/${bench.f})). For each one, everything the network stores about the transaction (raw XDR read as i128 and as 64-bit integers both ways, plus the RPC's decoded JSON as text) was searched for the amount and for the sender's new balance.`,
  "",
  "| Measure | Result |",
  "|---|---|",
  `| Payments where the amount appears anywhere in the transaction | **${s.amountFoundInTx} of ${s.payments}** |`,
  `| Payments where the sender's new balance appears | **${s.senderBalanceFoundInTx} of ${s.payments}** |`,
  `| Decrypted to the exact amount by the recipient | **${s.recipientDecryptsExactly} of ${s.payments}** |`,
  `| Readable with the auditor key (id 1, the default) | **${s.auditorKeyDecrypts} of ${s.payments}** |`,
  `| Readable with a random key | **${s.randomKeyDecrypts} of ${s.payments}** |`,
  `| Proof time, middle value (Node, 2 CPU cores) | ${s.medianProveSeconds} s |`,
  `| Submit time, middle value | ${s.medianSubmitSeconds} s |`,
  `| Network fee, middle value | ${(s.medianFeeStroops / 1e7).toFixed(4)} XLM |`,
].join("\n");

// Newest proof run.
const proofFile = files.filter((f) => f.startsWith("proof-")).pop();
const p = load(proofFile);
const proof = [
  `Run on ${p.ranAt.slice(0, 10)} against the deployed ${p.asset} inbox [\`${p.inbox.slice(0, 8)}…\`](https://stellar.expert/explorer/testnet/contract/${p.inbox}), with fresh accounts${p.service && p.service.startsWith("https://") ? `, through the live invoice service and fee sponsor at [${new URL(p.service).host}](${p.service.replace(/\/api$/, "")})` : ""} ([\`${proofFile}\`](bench/results/${proofFile})). **${p.steps.filter((x) => x.ok).length} of ${p.steps.length} steps passed.**`,
  "",
  "| Step | What ran | Result | Transaction |",
  "|---|---|---|---|",
  ...p.steps.map((x) => `| ${x.step} | ${x.what} | ${x.result.replace(/\(tx ([0-9a-f]{64})\)/g, (_, h) => `(${link(h)})`).replace(/tx ([0-9a-f]{64})/g, (_, h) => link(h))} | ${x.tx ? link(x.tx) : ""} |`),
].join("\n");

// Attacks, merged by name, preferring an entry with a transaction.
const byName = new Map();
for (const f of files.filter((x) => x.startsWith("attacks-"))) {
  for (const r of load(f).results) {
    const prev = byName.get(r.attack);
    // Newest run wins, unless it has no transaction and an older one does.
    if (!prev || r.tx || !prev.tx) byName.set(r.attack, r);
  }
}
const testsFor = {
  "Pay out of someone else's account": "`nobody_can_pay_from_someone_elses_account`, `payment_needs_the_payers_signature`",
  "Take a payment that is waiting for someone else": "`only_the_recipient_can_withdraw_their_pending_credit`",
  "Claim someone else's waiting payment into your own balance": "`claim_cannot_redirect_a_pending_credit`",
  "Redirect a cross-chain payment to yourself": "`front_run_funds_cannot_be_redirected_with_a_forged_message`",
  "Relay a cross-chain message with a made-up attestation": "`attestation_with_duplicate_or_too_few_signers_is_refused`",
  "Front-run: mint through Circle's forwarder so the payee is never credited": "`front_run_mint_through_forwarder_is_still_credited_once`",
  "Replay a cross-chain payment to be credited twice": "`replaying_a_message_is_refused`",
  "Point someone else's private payment at your own invoice": "invoice service signature check (`app/lib/server/pool.ts`)",
  "Read another business's invoices": "invoice service signature check (`app/lib/server/pool.ts`)",
  "Claim another invoice's payment as yours": "invoice service event check (`app/lib/server/pool.ts`)",
  "Get an invoice paid out twice by racing the service": "payout lock and status check (`app/lib/server/pool.ts`)",
  "Alter a payment receipt": "SDK proof verification",
  "Reuse a receipt made for someone else": "SDK proof verification",
};
const all = [...byName.values()];
const attacks = [
  `**${all.filter((r) => r.refused).length} of ${all.length} refused.** Each was run for real against the testnet contracts, the invoice service, the private pools and their relay (\`npm run attack\`, \`attack:viewkey\`, \`attack:pool\`).`,
  "",
  "| Attack | How | Result on testnet | Also attacked by |",
  "|---|---|---|---|",
  ...all.map((r) => {
    const word = r.refused ? (r.attack.startsWith("Front-run") ? "recovered: the real payee was credited" : r.attack.startsWith("Get an invoice paid out twice") ? "paid out exactly once" : "refused") : "**not refused**";
    return `| ${r.attack} | ${r.how} | ${word}${r.tx ? ` (${link(r.tx)})` : ""} | ${testsFor[r.attack] ?? ""} |`;
  }),
].join("\n");

// Who has the problem: the largest mainnet sample.
const mk = files
  .filter((f) => f.startsWith("market-"))
  .map((f) => ({ f, ...load(f) }))
  .sort((a, b) => b.summary.usdcPayments - a.summary.usdcPayments)[0];
const m = mk?.summary;
const market = m
  ? [
      `Measured on Stellar mainnet, read-only, by \`scripts/market-sample.mjs\` ([\`${mk.f}\`](bench/results/${mk.f})): the ${m.usdcPayments.toLocaleString("en-US")} most recent USDC payments ($${m.usdcVolume.toLocaleString("en-US")}, ${m.window.from.replace("T", " ").slice(0, 16)} to ${m.window.to.replace("T", " ").slice(0, 16)} UTC).`,
      "",
      "| Measure | Result |",
      "|---|---|",
      `| Payments that went to accounts paid by 2 or more different payers | **${m.shareOfPaymentsTo2PlusPayerRecipients}%** (to ${m.recipientsWith2PlusPayers} accounts) |`,
      `| Share of the money | ${m.shareOfVolumeTo2PlusPayerRecipients}% |`,
      `| Payments to accounts paid by 5 or more payers | ${m.shareOfPaymentsTo5PlusPayerRecipients}% (to ${m.recipientsWith5PlusPayers} accounts) |`,
      `| Middle payment size | $${m.medianUsdcPayment} |`,
      "",
      "Each of those payers can open the account it paid and read every other payment, payer and amount. These collecting accounts include businesses, exchanges and payment services.",
    ].join("\n")
  : "";

// Write.
const readmePath = path.join(root, "README.md");
const before = readFileSync(readmePath, "utf8");
let after = before;
for (const [name, body] of [["measured", measured], ["proof", proof], ["attacks", attacks], ["market", market]]) {
  const re = new RegExp(`(<!-- ${name}:start[^>]*-->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(after)) throw new Error(`README.md has no ${name} block`);
  after = after.replace(re, (_all, start, end) => `${start}\n${body}\n${end}`);
}
if (process.argv.includes("--check")) {
  if (after !== before) {
    console.error("README.md generated blocks are out of date: run node scripts/readme-blocks.mjs");
    process.exit(1);
  }
  console.log("README.md generated blocks are up to date");
} else {
  writeFileSync(readmePath, after);
  console.log(`README.md: measured from ${bench.f}, proof from ${proofFile}, ${all.length} attacks`);
}
