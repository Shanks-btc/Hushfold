/**
 * Donation pages, end to end, in real browsers on the site:
 *   The creator (test account) opens the pool, registers pool keys and makes a donation link with a QR code.
 *   A donor (fresh test account, empty pool) opens the link, connects, and donates 2 XLM: the app moves
 *   2.01 XLM into the donor's pool (public deposit), then sends 2 XLM privately through the relay.
 *   Checked on Horizon: the donation's source is the relay; neither the donor's address, the creator's address
 *   nor the amount is in it. The creator finds the 2 XLM note with its own keys.
 * Writes docs/donate-check.json and docs/screenshots/donate-*.png.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

const BASE = (process.env.BASE ?? "https://hushfold.vercel.app").replace(/\/$/, "");
const HORIZON = "https://horizon-testnet.stellar.org";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const shots = path.join(root, "docs", "screenshots");
const LONG = Number(process.env.LONG ?? 300_000);
const results: { check: string; ok: boolean; detail: string; tx?: string }[] = [];
const check = (c: string, ok: boolean, detail = "", tx?: string) => {
  results.push({ check: c, ok, detail, ...(tx ? { tx } : {}) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${c}${detail ? `  -> ${detail}` : ""}`);
};
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(shots, `donate-${n}.png`), fullPage: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const contexts: BrowserContext[] = [];
async function person(): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 520, height: 1100 } });
  contexts.push(ctx);
  const p = await ctx.newPage();
  p.setDefaultTimeout(LONG);
  return p;
}
const secretOf = (p: Page) => p.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith("pi:test-account:"))?.[1] ?? "");

try {
  const C = await person();
  const D = await person();
  await C.goto(`${BASE}/app`);
  await C.getByRole("button", { name: "Use a test account" }).click();
  await C.locator('button[aria-label="Copy your address"]').waitFor();
  const creator = Keypair.fromSecret(await secretOf(C)).publicKey();
  await C.goto(`${BASE}/pool`);
  await C.getByRole("radio", { name: "XLM" }).click();
  await C.getByText(/^XLM in the pool$/).waitFor();
  await C.locator("main").getByText(/Opening…/).waitFor({ state: "detached" });
  await C.getByRole("button", { name: "Register my pool keys" }).click();
  await C.getByText(/^Pool keys registered:/).waitFor();
  check("the creator registers pool keys", true);
  await C.getByLabel("Name shown to donors").fill("Ada's open-source fund");
  await C.getByLabel("A short message").fill("Thanks for keeping this project going.");
  await C.getByRole("button", { name: "Make my donation link" }).click();
  const url = (await C.locator("main p.font-mono.break-all").last().innerText()).trim();
  await C.getByRole("img", { name: "QR code for your donation page" }).locator("svg").waitFor();
  check("the creator makes a donation link with a QR code", url.includes("/donate?to=" + creator), url.slice(0, 70) + "…");
  await shot(C, "1-link");

  await D.goto(url);
  await D.getByRole("heading", { name: "Ada's open-source fund" }).waitFor();
  check("the donor opens the donation page: name and message shown", /Thanks for keeping this project going/.test(await D.locator("main").innerText()));
  await D.getByRole("button", { name: "Use a test account" }).click();
  await D.getByRole("button", { name: /Donate .* privately/ }).waitFor();
  const donor = Keypair.fromSecret(await secretOf(D)).publicKey();
  await D.getByRole("radio", { name: "5 XLM" }).click();
  await D.getByLabel("Amount (XLM)").fill("2");
  const t0 = Date.now();
  await D.getByRole("button", { name: /Donate 2 XLM privately/ }).click();
  await D.getByText(/2 XLM donated privately/).waitFor();
  const links = await D.locator('main a[href*="/tx/"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href.split("/tx/")[1]));
  const [donation, dep] = links;
  check("the donor donates 2 XLM (moved into the pool, then a private send through the relay)", !!donation && !!dep, `${((Date.now() - t0) / 1000).toFixed(0)} s`, donation);
  await shot(D, "2-done");

  const t = (await (await fetch(`${HORIZON}/transactions/${donation}`)).json()) as { source_account: string; envelope_xdr: string; result_xdr: string };
  const bytes = Buffer.concat([Buffer.from(t.envelope_xdr, "base64"), Buffer.from(t.result_xdr, "base64")]);
  const has = (a: string) => bytes.includes(Buffer.from(StrKey.decodeEd25519PublicKey(a)));
  const amt = Buffer.alloc(8);
  amt.writeBigUInt64BE(20_000_000n);
  check("independent check (Horizon): the donation's source is the relay; donor, creator and amount are not in it", t.source_account !== donor && !has(donor) && !has(creator) && !bytes.includes(amt), `source ${t.source_account.slice(0, 6)}…`);
  const d = (await (await fetch(`${HORIZON}/transactions/${dep}`)).json()) as { source_account: string };
  check("the deposit is the public step: it comes from the donor's account", d.source_account === donor, `source ${d.source_account.slice(0, 6)}…`, dep);

  await C.reload();
  await C.getByText(/^XLM in the pool$/).waitFor();
  await C.locator("main").getByText(/Opening…/).waitFor({ state: "detached" });
  await C.waitForFunction(() => (document.querySelector("main span.num.text-3xl")?.textContent?.trim() ?? "") === "2", null, { timeout: LONG }).catch(() => {});
  check("the creator finds the 2 XLM donation in its pool with its own keys", (await C.locator("main span.num.text-3xl").first().innerText()).trim() === "2");
  await shot(C, "3-received");
} catch (e) {
  check("run finished", false, (e as Error).message.slice(0, 300));
  for (const [i, c] of contexts.entries()) for (const pg of c.pages()) console.log(`page ${i}:`, (await pg.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 500));
} finally {
  await Promise.all(contexts.map((c) => c.close()));
  await browser.close();
}
const out = { ranAt: new Date().toISOString(), base: BASE, passed: results.filter((r) => r.ok).length, total: results.length, results };
fs.writeFileSync(path.join(root, "docs", "donate-check.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`\n${out.passed} of ${out.total} checks passed`);
process.exit(out.passed === out.total ? 0 : 1);
