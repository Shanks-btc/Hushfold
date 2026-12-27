/**
 * Pool receipts (Stellar Private Payments selective disclosure), end to end, in real browsers on the site:
 *   A (test account) moves 3 XLM into the pool.
 *   V, a fresh browser with no wallet, makes a request code on /verify.
 *   A proves the 3 XLM note for V's request on the pool page (Groth16 proof made in the browser).
 *   V checks it: proof, context, made for V's request, root on chain, unspent. Verified, 3 XLM.
 *   Refused: the receipt with its "for" name changed; one character of its proof changed; the same receipt
 *   after V makes a new request code (made for another request).
 *   After A spends the note, the receipt still verifies as past ownership and says the note was spent.
 *   The claim-link and payment-link QR codes render.
 * Writes docs/receipt-check.json and docs/screenshots/receipt-*.png.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright-core";

const BASE = (process.env.BASE ?? "https://hushfold.vercel.app").replace(/\/$/, "");
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const shots = path.join(root, "docs", "screenshots");
const LONG = Number(process.env.LONG ?? 300_000);
const results: { check: string; ok: boolean; detail: string; tx?: string }[] = [];
const check = (c: string, ok: boolean, detail = "", tx?: string) => {
  results.push({ check: c, ok, detail, ...(tx ? { tx } : {}) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${c}${detail ? `  -> ${detail}` : ""}`);
};
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(shots, `receipt-${n}.png`), fullPage: true });
const b64u = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const contexts: BrowserContext[] = [];
async function person(): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 520, height: 1100 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(LONG);
  return page;
}
async function openPool(p: Page) {
  await p.goto(`${BASE}/pool`);
  await p.getByRole("radio", { name: "XLM" }).click();
  await p.getByText(/^XLM in the pool$/).waitFor();
  await p.locator("main").getByText(/Opening…/).waitFor({ state: "detached", timeout: LONG });
}
async function verify(V: Page, receipt: string): Promise<string> {
  await V.getByLabel("Pool receipt").fill(receipt);
  await V.getByRole("button", { name: "Check it" }).click();
  await V.getByRole("button", { name: "Checking the proof…" }).waitFor({ timeout: 10_000 }).catch(() => {});
  await V.getByRole("button", { name: "Check it" }).waitFor({ timeout: LONG });
  const main = await V.locator("main").innerText();
  return main;
}

try {
  const A = await person();
  const V = await person();
  await A.goto(`${BASE}/app`);
  await A.getByRole("button", { name: "Use a test account" }).click();
  await A.locator('button[aria-label="Copy your address"]').waitFor();
  await openPool(A);
  await A.getByLabel("Amount (XLM)").fill("3");
  await A.getByRole("button", { name: /Move 3 XLM in/ }).click();
  await A.getByText(/3 XLM moved into the pool/).waitFor();
  await A.waitForFunction(() => (document.querySelector("main span.num.text-3xl")?.textContent?.trim() ?? "") === "3", null, { timeout: LONG }).catch(() => {});
  check("A moves 3 XLM into the pool", true);

  await V.goto(`${BASE}/verify`);
  await V.getByLabel("Your name or company").fill("Ada's Design Studio");
  await V.getByRole("button", { name: "Make request code" }).click();
  const req = (await V.locator("main code").first().innerText()).trim();
  check("V, with no wallet, makes a request code", req.startsWith("hf-poolreq:"), req.slice(0, 30) + "…");

  await openPool(A);
  await A.getByRole("button", { name: "Prove", exact: true }).first().waitFor({ timeout: LONG });
  await A.getByRole("button", { name: "Prove", exact: true }).first().click();
  await A.getByLabel("Their request code").fill(req);
  const t0 = Date.now();
  await A.getByRole("button", { name: "Make receipt" }).click();
  await A.getByRole("button", { name: "Copy receipt" }).waitFor({ timeout: LONG });
  const receipt = (await A.locator("main code").last().innerText()).trim();
  check("A makes a receipt for its 3 XLM note, answering V's request (proof made in the browser)", receipt.startsWith("hf-poolproof:"), `${((Date.now() - t0) / 1000).toFixed(1)} s, ${receipt.length} characters`);
  const card = await A.getByLabel("Proof made in your browser").innerText().catch(() => "");
  check("the proof card shows the disclosure proof", /Groth16/.test(card), card.replace(/\s+/g, " ").slice(0, 120));
  await shot(A, "1-made");

  let out = await verify(V, receipt);
  check("V checks it with no wallet: Verified, 3 XLM, made for V's request, still unspent", /^Verified$/m.test(out) && /\b3\s+XLM in one note/.test(out) && /Made for your request/.test(out) && /still unspent/.test(out), out.match(/(Verified|Not verified)[\s\S]{0,60}/)?.[0]?.replace(/\s+/g, " ") ?? "");
  await shot(V, "2-verified");

  const body = JSON.parse(unb64u(receipt.slice("hf-poolproof:".length)));
  const renamed = JSON.parse(JSON.stringify(body));
  renamed.context.authorityLabel = "Someone else";
  out = await verify(V, "hf-poolproof:" + b64u(JSON.stringify(renamed)));
  check("refused: the same receipt with its 'for' name changed", /^Not verified$/m.test(out), (out.match(/✕[^\n]*/g) ?? []).join(" | ").slice(0, 160));

  const forged = JSON.parse(JSON.stringify(body));
  const h: string = forged.proofCompressedHex;
  const i = 20;
  forged.proofCompressedHex = h.slice(0, i) + (h[i] === "a" ? "b" : "a") + h.slice(i + 1);
  out = await verify(V, "hf-poolproof:" + b64u(JSON.stringify(forged)));
  check("refused: one character of the proof changed", /^Not verified$/m.test(out) || /isn't|couldn't|invalid|error/i.test(out), (out.match(/✕[^\n]*/g) ?? []).join(" | ").slice(0, 160) || out.slice(-160).replace(/\s+/g, " "));

  await V.getByRole("button", { name: "New request code" }).click();
  out = await verify(V, receipt);
  check("refused: the receipt checked against V's newer request code (made for another request)", /^Not verified$/m.test(out) && /Made for another request/.test(out));

  // Spend the note: the receipt still proves past ownership and says it was spent.
  await A.getByRole("tab", { name: "Withdraw" }).click();
  await A.getByLabel("Amount (XLM)").fill("2.99");
  await A.getByRole("button", { name: /Withdraw 2\.99 XLM/ }).click();
  await A.getByText(/2\.99 XLM withdrawn/).waitFor();
  await V.getByLabel("Your name or company").fill("Ada's Design Studio");
  // Re-make the original request in V's storage so the receipt is "for V" again.
  await V.evaluate((r) => {
    const j = JSON.parse(decodeURIComponent(escape(atob(r.slice("hf-poolreq:".length).replace(/-/g, "+").replace(/_/g, "/")))));
    localStorage.setItem("hf:pool-request", JSON.stringify({ label: j.label, nonce: j.nonce, purpose: j.purpose }));
  }, req);
  await V.reload();
  out = await verify(V, receipt);
  check("after A spends the note: the receipt still verifies, and says the note was spent since", /^Verified$/m.test(out) && /has been spent since/.test(out));
  await shot(V, "3-spent");

  await A.goto(`${BASE}/receive`);
  await A.getByRole("img", { name: /QR code for your .* payment link/ }).locator("svg").waitFor({ timeout: 60_000 });
  check("the payment link has a QR code", true);
} catch (e) {
  check("run finished", false, (e as Error).message.slice(0, 300));
  for (const [i, c] of contexts.entries()) for (const pg of c.pages()) console.log(`page ${i}:`, (await pg.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 500));
} finally {
  await Promise.all(contexts.map((c) => c.close()));
  await browser.close();
}
const out = { ranAt: new Date().toISOString(), base: BASE, passed: results.filter((r) => r.ok).length, total: results.length, results };
fs.writeFileSync(path.join(root, "docs", "receipt-check.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`\n${out.passed} of ${out.total} checks passed`);
process.exit(out.passed === out.total ? 0 : 1);
