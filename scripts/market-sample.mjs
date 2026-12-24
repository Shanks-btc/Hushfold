#!/usr/bin/env node
/**
 * Who has the problem Hushfold solves, measured on Stellar mainnet (read-only).
 *
 * Pages back through the most recent mainnet payments on Horizon and keeps the
 * ones that deliver Circle's USDC (payments and path payments). For every
 * recipient it counts distinct payers. A recipient paid by several different
 * accounts is one whose payers can each look it up and see the others, with
 * amounts and dates: the exposure a confidential balance removes.
 *
 *   node scripts/market-sample.mjs [target USDC payments, default 5000]
 *
 * Writes bench/results/market-<time>.json. No keys, no writes, public data only.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HORIZON = "https://horizon.stellar.org";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"; // Circle
const target = Number(process.argv[2] ?? 5000);
const maxPages = 2500;

const isUsdc = (p) => p.asset_code === "USDC" && p.asset_issuer === USDC_ISSUER;
const kept = [];
let url = `${HORIZON}/payments?order=desc&limit=200&include_failed=false`;
let pages = 0;
let scanned = 0;
let newest = null;
let oldest = null;
while (kept.length < target && pages < maxPages) {
  let j;
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(url);
    if (r.ok) {
      j = await r.json();
      break;
    }
    await new Promise((ok) => setTimeout(ok, 1500 * (attempt + 1)));
  }
  if (!j) throw new Error(`Horizon kept failing at page ${pages}`);
  const recs = j._embedded.records;
  if (recs.length === 0) break;
  for (const p of recs) {
    scanned++;
    newest ??= p.created_at;
    oldest = p.created_at;
    if (!["payment", "path_payment_strict_send", "path_payment_strict_receive"].includes(p.type)) continue;
    if (!isUsdc(p)) continue;
    if (p.from === p.to) continue;
    kept.push({ from: p.from, to: p.to, amount: Number(p.amount), at: p.created_at });
  }
  url = j._links.next.href;
  pages++;
  if (pages % 50 === 0) process.stdout.write(`  ${pages} pages, ${scanned} payments scanned, ${kept.length} USDC payments\n`);
}

// Per recipient: distinct payers, payment count, volume.
const by = new Map();
for (const p of kept) {
  const r = by.get(p.to) ?? { payers: new Set(), n: 0, volume: 0 };
  r.payers.add(p.from);
  r.n++;
  r.volume += p.amount;
  by.set(p.to, r);
}
const recipients = [...by.values()];
const multi = recipients.filter((r) => r.payers.size >= 2);
const multi5 = recipients.filter((r) => r.payers.size >= 5);
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const totalVol = sum(kept, (p) => p.amount);
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const amounts = kept.map((p) => p.amount).sort((a, b) => a - b);

const summary = {
  network: "mainnet",
  asset: `USDC:${USDC_ISSUER}`,
  window: { from: oldest, to: newest },
  paymentsScanned: scanned,
  usdcPayments: kept.length,
  usdcVolume: Math.round(totalVol),
  medianUsdcPayment: amounts.length ? amounts[Math.floor(amounts.length / 2)] : null,
  recipients: recipients.length,
  recipientsWith2PlusPayers: multi.length,
  recipientsWith5PlusPayers: multi5.length,
  shareOfPaymentsTo2PlusPayerRecipients: pct(sum(multi, (r) => r.n), kept.length),
  shareOfVolumeTo2PlusPayerRecipients: pct(sum(multi, (r) => r.volume), totalVol),
  shareOfPaymentsTo5PlusPayerRecipients: pct(sum(multi5, (r) => r.n), kept.length),
};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "bench", "results");
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `market-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(file, JSON.stringify({ ranAt: new Date().toISOString(), method: "see scripts/market-sample.mjs", summary }, null, 1));
console.log(JSON.stringify(summary, null, 1));
console.log(`wrote ${path.relative(root, file)}`);
