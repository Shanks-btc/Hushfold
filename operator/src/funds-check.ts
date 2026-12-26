/**
 * Proof of funds, end to end, in real browsers on the site: Hushfold's own circuit, proved in the
 * browser, verified on chain by Hushfold's own contract.
 *   P (test account) moves 5 XLM into the pool.
 *   K, a fresh browser with no wallet, asks on /funds for proof of at least 3 XLM.
 *   P proves it on the Pool page; the relay submits it; the contract verifies the Groth16 proof,
 *   asks the pool that the root is known and the note unspent, and records an attestation.
 *   Checked on Horizon: the transaction's source is the relay; P's address and P's 5 XLM are not in it.
 *   K reads the attestation from the contract: at least 3 XLM, still unspent.
 *   Refused: asking for more than P holds (8 XLM) never reaches the chain; the same request can't be
 *   proved twice (AlreadyAttested). After P spends the note, K's check says it was spent.
 * Writes docs/funds-check.json and docs/screenshots/funds-*.png.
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
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(shots, `funds-${n}.png`), fullPage: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const contexts: BrowserContext[] = [];
async function person(): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 520, height: 1100 } });
  contexts.push(ctx);
  const p = await ctx.newPage();
  p.setDefaultTimeout(LONG);
  return p;
}
async function openPool(p: Page) {
  await p.goto(`${BASE}/pool`);
  await p.getByRole("radio", { name: "XLM" }).click();
  await p.getByText(/^XLM in the pool$/).waitFor();
  await p.locator("main").getByText(/Opening…/).waitFor({ state: "detached" });
}
async function request(K: Page, min: string): Promise<string> {
  await K.goto(`${BASE}/funds`);
  await K.getByLabel("Your name or company").fill("Lagos Rentals Ltd");
  await K.getByLabel(/At least/).fill(min);
  await K.getByRole("button", { name: /^(Make request|New request)$/ }).click();
  return (await K.locator("main code").first().innerText()).trim();
}
async function prove(P: Page, req: string) {
  await P.getByLabel("Their proof-of-funds request").fill(req);
  await P.getByRole("button", { name: "Prove it" }).click();
  await P.locator("main").getByText(/Proved at least|refused|can't cover|Couldn't|failed/).first().waitFor({ timeout: LONG });
  return P.locator("main").innerText();
}

try {
  const P = await person();
  const K = await person();
  await P.goto(`${BASE}/app`);
  await P.getByRole("button", { name: "Use a test account" }).click();
  await P.locator('button[aria-label="Copy your address"]').waitFor();
  const prover = Keypair.fromSecret(await P.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith("pi:test-account:"))?.[1] ?? "")).publicKey();
  await openPool(P);
  await P.getByLabel("Amount (XLM)").fill("5");
  await P.getByRole("button", { name: /Move 5 XLM in/ }).click();
  await P.getByText(/5 XLM moved into the pool/).waitFor();
  await P.waitForFunction(() => (document.querySelector("main span.num.text-3xl")?.textContent?.trim() ?? "") === "5", null, { timeout: LONG }).catch(() => {});
  check("P moves 5 XLM into the pool", true);

  const req = await request(K, "3");
  check("K, with no wallet, asks for proof of at least 3 XLM", req.startsWith("hf-fundsreq:"));

  await openPool(P);
  const t0 = Date.now();
  let out = await prove(P, req);
  const ok = /Proved at least 3 XLM to Lagos Rentals Ltd/.test(out);
  const tx = ok ? ((await P.locator('main a[href*="/tx/"]').last().getAttribute("href")) ?? "").split("/tx/")[1] ?? "" : "";
  check("P proves it in the browser with Hushfold's circuit; the contract verifies it on chain", ok && !!tx, `${((Date.now() - t0) / 1000).toFixed(0)} s in all; ${out.match(/verified on chain in ([\d.]+ s)/)?.[1] ?? "?"} of proving`, tx || undefined);
  const card = await P.getByLabel("Proof made in your browser").innerText().catch(() => "");
  check("the proof card names Hushfold's own circuit", /Hushfold's own circuit/.test(card) && /Groth16/.test(card), card.replace(/\s+/g, " ").slice(0, 110));
  await shot(P, "1-proved");

  if (tx) {
    const t = (await (await fetch(`${HORIZON}/transactions/${tx}`)).json()) as { source_account: string; envelope_xdr: string; result_xdr: string; successful: boolean };
    const bytes = Buffer.concat([Buffer.from(t.envelope_xdr, "base64"), Buffer.from(t.result_xdr, "base64")]);
    const five = Buffer.alloc(8);
    five.writeBigUInt64BE(50_000_000n);
    check("independent check (Horizon): source is the relay; P's address and P's 5 XLM are not in it", t.successful && t.source_account !== prover && !bytes.includes(Buffer.from(StrKey.decodeEd25519PublicKey(prover))) && !bytes.includes(five), `source ${t.source_account.slice(0, 6)}…`);
  }

  await K.getByRole("button", { name: "Check" }).click();
  await K.getByText(/Verified on chain|Nothing recorded/).waitFor({ timeout: 60_000 });
  out = await K.locator("main").innerText();
  check("K reads the attestation from the contract: at least 3 XLM, still unspent", /Verified on chain: they held at least\s+3\s+XLM/.test(out) && /still unspent now/.test(out));
  await shot(K, "2-verified");

  // The same request can't be proved twice.
  await openPool(P);
  out = await prove(P, req);
  check("refused: proving the same request again (the contract records each request once)", !/Proved at least/.test(out.split("Proving funds")[0] ?? out) && /refused|Error|failed/i.test(out), out.match(/[^.\n]*(refused|failed)[^.\n]*/i)?.[0]?.slice(0, 120) ?? "");

  // Asking for more than P holds: the browser can't make the proof.
  const big = await request(K, "8");
  await openPool(P);
  out = await prove(P, big);
  check("refused: a request for 8 XLM, more than P holds, never reaches the chain", /can't cover/.test(out), out.match(/Your XLM notes can't cover[^.]*/)?.[0] ?? "");

  // Spend the note: the original attestation now says so.
  await P.getByRole("tab", { name: "Withdraw" }).click();
  await P.getByLabel("Amount (XLM)").fill("4.99");
  await P.getByRole("button", { name: /Withdraw 4\.99 XLM/ }).click();
  await P.getByText(/4\.99 XLM withdrawn/).waitFor();
  await K.evaluate((r) => {
    const j = JSON.parse(decodeURIComponent(escape(atob(r.slice("hf-fundsreq:".length).replace(/-/g, "+").replace(/_/g, "/")))));
    localStorage.setItem("hf:funds-request", JSON.stringify({ label: j.label, nonce: j.nonce, code: j.code, min: j.min }));
  }, req);
  await K.goto(`${BASE}/funds`);
  await K.getByRole("button", { name: "Check" }).click();
  await K.getByText(/Verified on chain|Nothing recorded/).waitFor({ timeout: 60_000 });
  out = await K.locator("main").innerText();
  check("after P spends the note, K's check says some notes were spent since", /have been spent since/.test(out));
} catch (e) {
  check("run finished", false, (e as Error).message.slice(0, 300));
  for (const [i, c] of contexts.entries()) for (const pg of c.pages()) console.log(`page ${i}:`, (await pg.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 600));
} finally {
  await Promise.all(contexts.map((c) => c.close()));
  await browser.close();
}
const out = { ranAt: new Date().toISOString(), base: BASE, passed: results.filter((r) => r.ok).length, total: results.length, results };
fs.writeFileSync(path.join(root, "docs", "funds-check.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`\n${out.passed} of ${out.total} checks passed`);
process.exit(out.passed === out.total ? 0 : 1);
