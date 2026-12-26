/**
 * Claim links and the wallet picker, end to end, in real browsers on the site (BASE, default the live site):
 *   A (test account) moves 5 XLM into the pool and sends 2 XLM privately into a claim link.
 *   The chain shows only the relay: neither A's address nor the link's is in the transaction.
 *   C, a fresh browser with no wallet, opens the link, sees 2 XLM, and claims it to a public address D.
 *   D's balance grows by exactly what the page said; opening the link again says it was claimed.
 *   A damaged link and an unfunded payout address are refused before anything is sent.
 *   A makes a second link and takes it back into its own pool; the link then reads as claimed.
 *   A makes a third link; B, with its own wallet, claims it into B's private pool.
 *   The wallet picker lists the wallets Hushfold can use (Stellar Wallets Kit).
 * Writes docs/link-check.json and docs/screenshots/link-*.png.
 *
 *   BASE=https://hushfold.vercel.app CHROME=/usr/bin/google-chrome npx tsx src/link-check.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

const BASE = (process.env.BASE ?? "https://hushfold.vercel.app").replace(/\/$/, "");
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const HORIZON = "https://horizon-testnet.stellar.org";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const shots = path.join(root, "docs", "screenshots");
fs.mkdirSync(shots, { recursive: true });
const LONG = Number(process.env.LONG ?? 300_000);

const results: { check: string; ok: boolean; detail: string; tx?: string }[] = [];
const check = (c: string, ok: boolean, detail = "", tx?: string) => {
  results.push({ check: c, ok, detail, ...(tx ? { tx } : {}) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${c}${detail ? `  -> ${detail}` : ""}`);
};
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(shots, `link-${n}.png`), fullPage: true });
const txOf = (text: string) => text.match(/stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/)?.[1] ?? "";

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const contexts: BrowserContext[] = [];
async function person(): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 520, height: 1100 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(LONG);
  page.on("console", (m) => m.type() === "error" && console.log(`[console ${contexts.length}]`, m.text().slice(0, 300)));
  return page;
}
async function testAccount(p: Page): Promise<string> {
  await p.goto(`${BASE}/app`);
  await p.getByRole("button", { name: "Use a test account" }).click();
  await p.locator('button[aria-label="Copy your address"]').waitFor();
  await p.getByRole("radio", { name: "XLM" }).click();
  const secret = await p.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith("pi:test-account:"))?.[1] ?? "");
  return Keypair.fromSecret(secret).publicKey();
}
async function openPool(p: Page) {
  await p.goto(`${BASE}/pool`);
  await p.getByRole("radio", { name: "XLM" }).click();
  await p.getByText(/^XLM in the pool$/).waitFor();
  await p.locator("main").getByText(/Opening…/).waitFor({ state: "detached", timeout: LONG });
}
const bigNum = async (p: Page) => (await p.locator("main span.num.text-3xl").first().innerText()).trim();
async function waitNum(p: Page, v: string) {
  await p.waitForFunction((want) => (document.querySelector("main span.num.text-3xl")?.textContent?.trim() ?? "") === want, v, { timeout: LONG }).catch(() => {});
}
async function lastTx(p: Page) {
  return txOf((await p.locator('main a[href*="/tx/"]').last().getAttribute("href")) ?? "");
}
async function xlm(address: string): Promise<number> {
  const r = await fetch(`${HORIZON}/accounts/${address}`);
  if (!r.ok) return 0;
  const j = (await r.json()) as { balances: { asset_type: string; balance: string }[] };
  return Number(j.balances.find((b) => b.asset_type === "native")?.balance ?? 0);
}
async function makeLink(A: Page, amount: string): Promise<{ url: string; tx: string; checked: string }> {
  await A.getByRole("tab", { name: "Send privately" }).click();
  await A.getByRole("radio", { name: "As a link" }).click();
  await A.getByLabel("Amount (XLM)").fill(amount);
  await A.getByRole("button", { name: new RegExp(`Make a ${amount.replace(".", "\\.")} XLM link`) }).click();
  await A.getByText(new RegExp(`${amount.replace(".", "\\.")} XLM sent privately into a link`)).waitFor();
  const url = (await A.locator("main p.font-mono.break-all").last().innerText()).trim();
  const checked = await A.getByText(/^Checked on chain:/).innerText().catch(() => "");
  return { url, tx: await lastTx(A), checked };
}
async function openLink(C: Page, url: string) {
  await C.goto(url);
  await C.getByText(/XLM waiting for you/).waitFor();
  await C.locator("main").getByText(/Opening…|Finding the payment|Checking it against/).first().waitFor({ state: "detached", timeout: LONG }).catch(() => {});
  await C.locator("main span.num.text-3xl").first().waitFor({ timeout: LONG });
}

try {
  const A = await person();
  const B = await person();
  const C = await person(); // no wallet at all
  const [addrA, addrB] = await Promise.all([testAccount(A), testAccount(B)]);
  await Promise.all([openPool(A), openPool(B)]);
  check("A and B open the pool (test accounts)", /^G/.test(addrA) && /^G/.test(addrB));

  await A.getByLabel("Amount (XLM)").fill("5");
  await A.getByRole("button", { name: /Move 5 XLM in/ }).click();
  await A.getByText(/5 XLM moved into the pool/).waitFor();
  await waitNum(A, "5");
  check("A moves 5 XLM into the pool", (await bigNum(A)) === "5", "", await lastTx(A));

  // 1. A link, claimed to a public address by someone with no wallet.
  const l1 = await makeLink(A, "2");
  check("A sends 2 XLM privately into a claim link", /\/claim#hf-claim:/.test(l1.url), l1.url.slice(0, 48) + "…", l1.tx);
  check("the app checks the chain: source is the relay; A's address, the link's address and the amount are not in it", /source is Hushfold's relay/.test(l1.checked) && /Your address is not in it, theirs is not in it, and the amount is not in it/.test(l1.checked), l1.checked.replace(/\s+/g, " ").slice(0, 140));
  const t = (await (await fetch(`${HORIZON}/transactions/${l1.tx}`)).json()) as { source_account: string; envelope_xdr: string; result_xdr: string };
  const bytes = Buffer.concat([Buffer.from(t.envelope_xdr, "base64"), Buffer.from(t.result_xdr, "base64")]);
  const amt = Buffer.alloc(8);
  amt.writeBigUInt64BE(20_000_000n);
  check("independent check (Horizon): A's address and the amount are not in the stored transaction", !bytes.includes(Buffer.from(StrKey.decodeEd25519PublicKey(addrA))) && !bytes.includes(amt), `source ${t.source_account.slice(0, 6)}…`);
  await shot(A, "1-made");

  await openLink(C, l1.url);
  await waitNum(C, "2");
  check("C, with no wallet, opens the link and sees 2 XLM waiting", (await bigNum(C)) === "2");
  check("the link's secret is removed from the address bar once opened", !C.url().includes("hf-claim"), C.url());
  await shot(C, "2-opened");

  const unfunded = Keypair.random().publicKey();
  await C.getByLabel("Stellar address").fill(unfunded);
  await C.getByRole("button", { name: /^Claim / }).click();
  await C.getByText(/doesn't exist on testnet yet/).waitFor();
  check("a payout to an address that doesn't exist is refused before anything is sent", true);

  const D = Keypair.random().publicKey();
  await fetch(`https://friendbot.stellar.org?addr=${D}`);
  const before = await xlm(D);
  const claimLabel = await C.getByRole("button", { name: /^Claim / }).innerText();
  const willGet = Number(claimLabel.match(/Claim ([\d.]+) XLM/)?.[1] ?? 0);
  await C.getByLabel("Stellar address").fill(D);
  await C.getByRole("button", { name: /^Claim / }).click();
  await C.getByText(/XLM sent to G/).waitFor();
  const ctx = await lastTx(C);
  let after = before;
  for (let i = 0; i < 10 && after === before; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    after = await xlm(D);
  }
  const ct = (await (await fetch(`${HORIZON}/transactions/${ctx}`)).json()) as { source_account: string };
  check("C claims it to a public address D through the relay", ct.source_account !== D && ct.source_account !== addrA, `source ${ct.source_account.slice(0, 6)}… (relay)`, ctx);
  check("D's balance grew by exactly what the page said (2 XLM less the pool fee)", Math.abs(after - before - willGet) < 1e-7, `+${(after - before).toFixed(7)} XLM, page said ${willGet}`);
  await shot(C, "3-claimed");

  await openLink(C, l1.url);
  await C.getByText(/This link has been claimed/).waitFor();
  check("opening the link again: it has been claimed, nothing more to take", true);

  await C.goto(`${BASE}/claim`);
  const broken = l1.url.split("#")[1]!.replace(/.(.{6})$/, "x$1");
  await C.getByLabel("Claim link").fill(broken);
  await C.getByRole("button", { name: "Open it" }).click();
  const bad = await C.getByText(/damaged|claimed|Nothing has arrived/).first().innerText();
  check("a damaged link is refused or finds nothing (its keys don't match any note)", /damaged|Nothing has arrived/.test(bad), bad.slice(0, 80));

  // 2. A takes back an unclaimed link.
  await openPool(A);
  const l2 = await makeLink(A, "1");
  check("A sends 1 XLM into a second link", !!l2.tx, "", l2.tx);
  await openPool(A);
  await A.getByText("Waiting to be claimed").first().waitFor();
  const balBefore = Number(await bigNum(A));
  await A.getByRole("button", { name: "Take back" }).first().click();
  await A.getByText(/XLM taken back into your pool/).waitFor();
  const tb = await lastTx(A);
  await A.waitForFunction((b) => Number(document.querySelector("main span.num.text-3xl")?.textContent ?? 0) > b, balBefore, { timeout: LONG }).catch(() => {});
  check("A takes the unclaimed link back into its own pool, privately", Number(await bigNum(A)) > balBefore, `pool ${balBefore} -> ${await bigNum(A)} XLM`, tb);
  await shot(A, "4-taken-back");
  await openLink(C, l2.url);
  await C.getByText(/This link has been claimed/).waitFor();
  check("the taken-back link can no longer be claimed", true);

  // 3. B claims a link into B's own pool.
  const l3 = await makeLink(A, "1");
  check("A sends 1 XLM into a third link", !!l3.tx, "", l3.tx);
  await B.goto(l3.url);
  await B.getByText(/XLM waiting for you/).waitFor();
  await B.getByRole("button", { name: "Move it into my private pool" }).click();
  await B.getByText(/moved into your private pool/).waitFor();
  const bc = await lastTx(B);
  await openPool(B);
  await B.waitForFunction(() => Number(document.querySelector("main span.num.text-3xl")?.textContent ?? 0) > 0, null, { timeout: LONG }).catch(() => {});
  check("B claims it into B's own private pool (a private send through the relay)", Number(await bigNum(B)) > 0, `B's pool ${await bigNum(B)} XLM`, bc);

  // 4. The wallet picker.
  const W = await person();
  await W.goto(`${BASE}/app`);
  await W.getByRole("button", { name: "Connect a wallet" }).click();
  const dialog = W.getByRole("dialog", { name: "Connect a wallet" });
  await dialog.waitFor();
  const names = await dialog.locator("li").allInnerTexts();
  const want = ["Freighter", "xBull", "LOBSTR", "Hana"];
  check("the wallet picker lists the wallets that can sign SEP-53 messages (Stellar Wallets Kit)", want.every((w) => names.some((n) => n.includes(w))), names.map((n) => n.split("\n")[0]).join(", "));
  await shot(W, "5-picker");
} catch (e) {
  check("run finished", false, (e as Error).message.slice(0, 300));
  for (const [i, c] of contexts.entries()) for (const pg of c.pages()) {
    await pg.screenshot({ path: `/tmp/link-fail-${i}.png`, fullPage: true }).catch(() => {});
    console.log(`page ${i}:`, (await pg.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 600));
  }
} finally {
  await Promise.all(contexts.map((c) => c.close()));
  await browser.close();
}

const out = { ranAt: new Date().toISOString(), base: BASE, passed: results.filter((r) => r.ok).length, total: results.length, results };
fs.writeFileSync(path.join(root, "docs", "link-check.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`\n${out.passed} of ${out.total} checks passed`);
process.exit(out.passed === out.total ? 0 : 1);
