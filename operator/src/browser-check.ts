/**
 * Two people in two browsers, on the site (BASE, default the live site):
 *   A makes a test account, registers for XLM, hides 3 XLM and sends 1.2345678 XLM privately to B.
 *   Each proof shows a proof receipt (made and checked in the browser).
 *   A's activity adds up to its balance, and A downloads a CSV statement.
 *   A shares its XLM view key; B opens it on /view without a wallet and sees A's balance and history.
 *   A view key with one character changed, and A's key relabelled as B's, are refused.
 *   Writes docs/browser-check.json and screenshots to docs/screenshots/check-*.png.
 *
 *   BASE=https://hushfold.vercel.app CHROME=/usr/bin/google-chrome npx tsx src/browser-check.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright-core";

const BASE = (process.env.BASE ?? "https://hushfold.vercel.app").replace(/\/$/, "");
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const shots = path.join(root, "docs", "screenshots");
fs.mkdirSync(shots, { recursive: true });

const results: { check: string; ok: boolean; detail: string }[] = [];
const check = (c: string, ok: boolean, detail = "") => {
  results.push({ check: c, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${c}${detail ? `  -> ${detail}` : ""}`);
};
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(shots, `check-${n}.png`), fullPage: true });
const LONG = 240_000;

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
async function person() {
  const ctx = await browser.newContext({ viewport: { width: 520, height: 1000 }, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(LONG);
  return page;
}
async function testAccount(p: Page) {
  await p.goto(`${BASE}/app`);
  await p.getByRole("button", { name: "Use a test account" }).click();
  await p.getByRole("radio", { name: "XLM" }).click();
  await p.getByRole("button", { name: /^Register$/ }).waitFor({ timeout: LONG });
  return (await p.locator('button[aria-label="Copy your address"]').getAttribute("title")) ?? "";
}
async function register(p: Page) {
  await p.getByRole("button", { name: /^Register$/ }).click();
  await p.getByText(/^Registered:/).waitFor({ timeout: LONG });
}
async function addressOf(p: Page) {
  await p.locator('button[aria-label="Copy your address"]').click();
  return (await p.evaluate(() => navigator.clipboard.readText())).trim();
}

try {
  const A = await person();
  const B = await person();
  await Promise.all([testAccount(A), testAccount(B)]);
  await Promise.all([register(A), register(B)]);
  const [addrA, addrB] = [await addressOf(A), await addressOf(B)];
  check("two test accounts made and registered for XLM in the browser", /^G[A-Z2-7]{55}$/.test(addrA) && /^G[A-Z2-7]{55}$/.test(addrB), `${addrA.slice(0, 6)}…, ${addrB.slice(0, 6)}…`);
  const reg = A.getByLabel("Proof made in your browser");
  await reg.waitFor();
  const regText = await reg.innerText();
  check("the registration proof shows a proof receipt: made and checked in this browser", /Registration/.test(regText) && /Checked here\s*yes/.test(regText), regText.split("\n").slice(3, 9).join(" ").replace(/\s+/g, " "));

  // Hide 3 XLM, then send 1.2345678 privately to B.
  await A.goto(`${BASE}/hide`);
  await A.getByLabel("Amount (XLM)").fill("3");
  await A.getByRole("button", { name: /^Hide 3 XLM/ }).click();
  await A.getByText(/3 XLM hidden and spendable/).waitFor({ timeout: LONG });
  await A.goto(`${BASE}/pay`);
  await A.getByLabel("Stellar account").fill(addrB);
  await A.getByRole("tab", { name: "Sealed balance" }).click();
  await A.getByLabel("Amount (XLM)").fill("1.2345678");
  const t0 = Date.now();
  await A.getByRole("button", { name: /Pay 1\.2345678 XLM privately/ }).click();
  await A.getByText(/^Paid 1\.2345678 XLM/).waitFor({ timeout: LONG });
  const sendSecs = (Date.now() - t0) / 1000;
  const rec = await A.getByLabel("Proof made in your browser").innerText();
  check("private send: proof receipt for the transfer proof, checked in the browser before sending", /Private send/.test(rec) && /Checked here\s*yes/.test(rec), `${rec.match(/Proving time\s*([\d.]+ m?s)/)?.[1]} to prove, ${rec.match(/Proof size\s*([\d.]+ KB)/)?.[1]}, whole send ${sendSecs.toFixed(1)} s`);
  await shot(A, "1-send-proof");

  // Activity adds up, statement downloads.
  await A.goto(`${BASE}/app`);
  await A.getByRole("button", { name: /Show|Hide/ }).first().click().catch(() => {});
  const adds = A.getByText(/These payments add up exactly to your hidden balance/);
  await adds.waitFor({ timeout: LONG });
  check("wallet activity adds up exactly to the hidden balance", true, (await adds.innerText()).trim());
  const [dl] = await Promise.all([A.waitForEvent("download"), A.getByRole("button", { name: "Statement (CSV)" }).click()]);
  const csv = fs.readFileSync((await dl.path())!, "utf8");
  check("statement CSV lists the private send with its decrypted amount and the running balance", /sent privately,G[A-Z2-7]{55},-1\.2345678,XLM,1\.7654322,/.test(csv), csv.trim().split("\n").slice(-1)[0]!.slice(0, 110));
  await shot(A, "2-activity");

  // B, the recipient, sees the payment arrive and its own history add up.
  await B.goto(`${BASE}/app`);
  await B.getByRole("radio", { name: "XLM" }).click();
  await B.getByRole("button", { name: /Show amounts/ }).click().catch(() => {});
  const badds = B.getByText(/These payments add up exactly to your hidden balance/);
  await badds.waitFor({ timeout: LONG });
  const bbody = await B.locator("main").innerText();
  check("the recipient decrypts the payment in its browser and its history adds up", /Received privately from[\s\S]{0,120}1\.2345678 XLM/.test(bbody), (await badds.innerText()).trim());
  await shot(B, "2b-recipient");

  // A shares its view key; B opens it without a wallet.
  await A.goto(`${BASE}/prove#view-key`);
  await A.getByRole("tab", { name: "Share a view key" }).click();
  await A.getByRole("checkbox").check();
  await A.getByRole("button", { name: "Show my view key" }).click();
  const vk = (await A.getByLabel("View key").inputValue()).trim();
  check("A's view key is shown only after acknowledging it can't be taken back", vk.startsWith("hf-view:"));
  await shot(A, "3-share-view-key");

  const V = await person(); // a third browser with no wallet: the view-key holder
  await V.goto(`${BASE}/view`);
  check("the view page needs no wallet", !(await V.getByRole("button", { name: "Use a test account" }).isVisible()));
  await V.getByLabel("View key").fill(vk);
  await V.getByRole("button", { name: "Open", exact: true }).click();
  await V.getByText(/Key checked: it matches the viewing key/).waitFor({ timeout: LONG });
  const body = await V.locator("main").innerText();
  check("the view-key holder sees A's hidden balance: 1.7654322 XLM", /1\.7654322\s*XLM/.test(body));
  check("the view-key holder sees the private send's amount in A's history", /Sent privately to[\s\S]{0,80}−1\.2345678/.test(body));
  check("the view-key holder's view adds up exactly to the balance", /add up exactly to this balance/.test(body));
  await shot(V, "4-view-key-opened");

  const flipped = vk.slice(0, -3) + (vk.at(-3) === "A" ? "B" : "A") + vk.slice(-2);
  await V.getByLabel("View key").fill(flipped);
  await V.getByRole("button", { name: "Open", exact: true }).click();
  const e1 = V.getByText(/not .*view key|cut off or changed|incomplete/);
  await e1.waitFor({ timeout: LONG });
  check("a view key with one character changed is refused", true, (await e1.innerText()).slice(0, 120));
  const o = JSON.parse(Buffer.from(vk.slice(8), "base64url").toString());
  const wrongKey = "hf-view:" + Buffer.from(JSON.stringify({ ...o, k: (BigInt("0x" + o.k) + 1n).toString(16) })).toString("base64url");
  await V.getByLabel("View key").fill(wrongKey);
  await V.getByRole("button", { name: "Open", exact: true }).click();
  const e0 = V.getByText(/doesn't match the viewing key the account registered/);
  await e0.waitFor({ timeout: LONG });
  check("a well-formed key with a different secret is refused by the on-chain check", true, (await e0.innerText()).slice(0, 120));
  const relabelled = "hf-view:" + Buffer.from(JSON.stringify({ ...o, a: addrB })).toString("base64url");
  await V.getByLabel("View key").fill(relabelled);
  await V.getByRole("button", { name: "Open", exact: true }).click();
  const e2 = V.getByText(/doesn't match the viewing key the account registered/);
  await e2.waitFor({ timeout: LONG });
  check("A's view key relabelled as B's is refused by the on-chain check", true, (await e2.innerText()).slice(0, 120));
  await shot(V, "5-view-key-refused");

  // Receipt for the private send: the view-key holder asks, A answers, the view-key holder checks (lookups now go through the archive).
  await V.goto(`${BASE}/prove`);
  await V.getByRole("tab", { name: "Check a receipt" }).click();
  await V.getByRole("button", { name: "Create request code" }).click();
  const req = (await V.locator("code", { hasText: "pi-request:" }).innerText()).trim();
  await A.goto(`${BASE}/prove`);
  await A.getByPlaceholder("pi-request:…").fill(req);
  await A.locator("label", { hasText: "Sent to" }).first().locator('input[type="radio"]').check();
  await A.getByRole("button", { name: "Create receipt" }).click();
  const receipt = (await A.locator("code", { hasText: "pi-receipt:" }).innerText({ timeout: LONG })).trim();
  const rr = await A.getByLabel("Proof made in your browser").innerText();
  check("A makes a receipt for the private send in the browser, with a proof receipt", receipt.startsWith("pi-receipt:") && /Receipt/.test(rr) && /Checked here\s*yes/.test(rr), `${rr.match(/Proving time\s*([\d.]+ m?s)/)?.[1]} to prove`);
  await V.getByPlaceholder("pi-receipt:…").fill(receipt);
  await V.getByRole("button", { name: "Check receipt" }).click();
  const ver = V.getByText(/^Verified:/);
  await ver.waitFor({ timeout: LONG });
  const vt = await ver.innerText();
  check("the verifier checks the receipt with no account: 1.2345678 XLM, that one payment", /sent\s+1\.2345678 XLM/.test(vt), vt.replace(/\s+/g, " ").slice(0, 110));
  await shot(V, "6-receipt-verified");
} catch (e) {
  check("run finished", false, String((e as Error).message).split("\n")[0]!);
} finally {
  await browser.close();
}
const passed = results.filter((r) => r.ok).length;
fs.writeFileSync(path.join(root, "docs", "browser-check.json"), JSON.stringify({ site: BASE, ranAt: new Date().toISOString(), passed, failed: results.length - passed, results }, null, 2));
console.log(`\n${passed} passed, ${results.length - passed} failed`);
process.exit(passed === results.length ? 0 : 1);
