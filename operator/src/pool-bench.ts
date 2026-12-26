/**
 * Measures the private pool on the live site (npm run pool:bench, N=20 by default): A deposits once,
 * then makes N private sends of random amounts to B through the app. For each, everything Horizon
 * stores about the transaction (envelope and result) is searched for A's address, B's address and
 * the amount (8-byte big- and little-endian, and as decimal text), and its source and fee are read.
 * Writes bench/results/pool-XLM-<time>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright-core";
import { StrKey, Keypair } from "@stellar/stellar-sdk";

const BASE = (process.env.BASE ?? "https://hushfold.vercel.app").replace(/\/$/, "");
const N = Number(process.env.N ?? 20);
const HORIZON = "https://horizon-testnet.stellar.org";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LONG = 300_000;
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
async function person(): Promise<{ page: Page; address: string }> {
  const ctx = await browser.newContext({ viewport: { width: 520, height: 1100 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(LONG);
  await page.goto(`${BASE}/app`);
  await page.getByRole("button", { name: "Use a test account" }).click();
  await page.locator('button[aria-label="Copy your address"]').waitFor();
  const secret = await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith("pi:test-account:"))?.[1] ?? "");
  await page.goto(`${BASE}/pool`);
  await page.getByRole("radio", { name: "XLM" }).click();
  await page.locator("main").getByText(/Opening…/).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Register my pool keys" }).click();
  await page.getByText(/^Pool keys registered:/).waitFor();
  return { page, address: Keypair.fromSecret(secret).publicKey() };
}
const [A, B] = await Promise.all([person(), person()]);
const total = N * 3 + 2;
await A.page.getByLabel("Amount (XLM)").fill(String(total));
await A.page.getByRole("button", { name: new RegExp(`Move ${total} XLM in`) }).click();
await A.page.getByText(new RegExp(`${total} XLM moved into the pool`)).waitFor();
await A.page.getByRole("tab", { name: "Send privately" }).click();
const runs: { tx: string; amount: string; seconds: number; source: string; feeStroops: number; senderFound: boolean; recipientFound: boolean; amountFound: boolean }[] = [];
const keyA = Buffer.from(StrKey.decodeEd25519PublicKey(A.address));
const keyB = Buffer.from(StrKey.decodeEd25519PublicKey(B.address));
for (let i = 0; i < N; i++) {
  const units = BigInt(1_000_000 + Math.floor(Math.random() * 19_000_000)); // 0.1 to 2 XLM, random
  const text = `${units / 10_000_000n}.${(units % 10_000_000n).toString().padStart(7, "0")}`.replace(/0+$/, "").replace(/\.$/, "");
  await A.page.getByLabel("Their Stellar address").fill(B.address);
  await A.page.getByLabel("Amount (XLM)").fill(text);
  const t0 = Date.now();
  await A.page.getByRole("button", { name: /privately$/ }).click();
  await A.page.getByText(new RegExp(`${text.replace(".", "\\.")} XLM sent privately to`)).waitFor();
  const seconds = (Date.now() - t0) / 1000;
  const href = await A.page.locator('main a[href*="/tx/"]').last().getAttribute("href");
  const tx = href!.split("/tx/")[1]!;
  const t = (await (await fetch(`${HORIZON}/transactions/${tx}`)).json()) as { source_account: string; envelope_xdr: string; result_xdr: string; fee_charged: string };
  const bytes = Buffer.concat([Buffer.from(t.envelope_xdr, "base64"), Buffer.from(t.result_xdr, "base64")]);
  const be = Buffer.alloc(8); be.writeBigUInt64BE(units);
  const le = Buffer.alloc(8); le.writeBigUInt64LE(units);
  const amountFound = bytes.includes(be) || bytes.includes(le) || JSON.stringify(t).includes(units.toString());
  runs.push({ tx, amount: units.toString(), seconds, source: t.source_account, feeStroops: Number(t.fee_charged), senderFound: bytes.includes(keyA), recipientFound: bytes.includes(keyB), amountFound });
  console.log(`${i + 1}/${N} ${text} XLM ${tx.slice(0, 10)} ${seconds.toFixed(1)} s sender:${runs.at(-1)!.senderFound} recipient:${runs.at(-1)!.recipientFound} amount:${amountFound}`);
}
await B.page.reload();
await B.page.getByRole("radio", { name: "XLM" }).click();
await B.page.locator("main").getByText(/Opening…/).waitFor({ state: "detached" });
const sum = runs.reduce((s, r) => s + BigInt(r.amount), 0n);
await B.page.waitForFunction((want) => (document.querySelector("main span.num.text-3xl")?.textContent?.trim().replace(/,/g, "") ?? "") === want, `${sum / 10_000_000n}.${(sum % 10_000_000n).toString().padStart(7, "0")}`.replace(/0+$/, "").replace(/\.$/, ""), { timeout: LONG }).catch(() => {});
const bBal = (await B.page.locator("main span.num.text-3xl").first().innerText()).trim().replace(/,/g, "");
await browser.close();
const mid = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
const relay = runs[0]?.source;
const summary = {
  ranAt: new Date().toISOString(), site: BASE, asset: "XLM", payments: N,
  relaySource: runs.filter((r) => r.source === relay && r.source !== A.address).length,
  senderFoundInTx: runs.filter((r) => r.senderFound).length,
  recipientFoundInTx: runs.filter((r) => r.recipientFound).length,
  amountFoundInTx: runs.filter((r) => r.amountFound).length,
  recipientBalanceMatches: bBal === `${sum / 10_000_000n}.${(sum % 10_000_000n).toString().padStart(7, "0")}`.replace(/0+$/, "").replace(/\.$/, ""),
  medianSendSeconds: Number(mid(runs.map((r) => r.seconds)).toFixed(1)),
  medianFeeXlm: Number((mid(runs.map((r) => r.feeStroops)) / 1e7).toFixed(4)),
};
const out = path.join(root, "bench", "results", `pool-XLM-${summary.ranAt.replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(out, JSON.stringify({ summary, sender: A.address, recipient: B.address, runs }, null, 1));
console.log(JSON.stringify(summary, null, 1), `\nWrote ${path.relative(root, out)}`);
