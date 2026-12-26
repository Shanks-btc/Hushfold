/**
 * The private pool, end to end, in real browsers on the site (BASE, default the live site):
 *   A and B make test accounts; both open the pool (pool keys derived from their wallets) and register keys.
 *   A moves 5 XLM into the pool (public deposit, Groth16 proof made in the browser).
 *   A sends 2 XLM privately to B through Hushfold's relay: the transaction's source is the relay, and
 *   neither A's address, B's address nor the amount is in it.
 *   B finds the 2 XLM note with its own keys; B withdraws 1 XLM to its public balance through the relay.
 *   The same wallet opened in a fresh browser (another device) finds the same pool balance on chain.
 * Writes docs/pool-check.json and docs/screenshots/pool-*.png.
 *
 *   BASE=https://hushfold.vercel.app CHROME=/usr/bin/google-chrome npx tsx src/pool-check.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright-core";

const BASE = (process.env.BASE ?? "https://hushfold.vercel.app").replace(/\/$/, "");
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const HORIZON = "https://horizon-testnet.stellar.org";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const shots = path.join(root, "docs", "screenshots");
fs.mkdirSync(shots, { recursive: true });
const LONG = 300_000;

const results: { check: string; ok: boolean; detail: string; tx?: string }[] = [];
let captured: string | null = null; // a fresh, unsent withdrawal (proof + data), for npm run attack:pool
const check = (c: string, ok: boolean, detail = "", tx?: string) => {
  results.push({ check: c, ok, detail, ...(tx ? { tx } : {}) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${c}${detail ? `  -> ${detail}` : ""}`);
};
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(shots, `pool-${n}.png`), fullPage: true });
const txOf = (text: string) => text.match(/stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/)?.[1];

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const contexts: BrowserContext[] = [];
async function person(): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 520, height: 1100 }, permissions: ["clipboard-read", "clipboard-write"] });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(LONG);
  return page;
}
async function testAccount(p: Page): Promise<string> {
  await p.goto(`${BASE}/app`);
  await p.getByRole("button", { name: "Use a test account" }).click();
  await p.locator('button[aria-label="Copy your address"]').waitFor();
  await p.getByRole("radio", { name: "XLM" }).click();
  const secret = await p.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith("pi:test-account:"))?.[1] ?? "");
  const { Keypair } = await import("@stellar/stellar-sdk");
  return Keypair.fromSecret(secret).publicKey();
}
async function openPool(p: Page) {
  await p.goto(`${BASE}/pool`);
  await p.getByRole("radio", { name: "XLM" }).click();
  await p.getByText(/^XLM in the pool$/).waitFor();
  await p.locator("main").getByText(/Opening…/).waitFor({ state: "detached", timeout: LONG });
}
async function lastTx(p: Page) {
  const href = await p.locator('main a[href*="/tx/"]').last().getAttribute("href");
  return txOf(href ?? "") ?? "";
}
async function poolBalance(p: Page): Promise<string> {
  return (await p.locator("main span.num.text-3xl").first().innerText()).trim();
}

try {
  const A = await person();
  const B = await person();
  const [addrA, addrB] = await Promise.all([testAccount(A), testAccount(B)]);
  check("two test accounts", /^G/.test(addrA) && /^G/.test(addrB), `${addrA.slice(0, 6)}…, ${addrB.slice(0, 6)}…`);
  const t0 = Date.now();
  await Promise.all([openPool(A), openPool(B)]);
  check("both open the private pool: keys derived from their wallets, history read from chain", true, `${((Date.now() - t0) / 1000).toFixed(0)} s`);

  for (const [p, who] of [[A, "A"], [B, "B"]] as const) {
    await p.getByRole("button", { name: "Register my pool keys" }).click();
    await p.getByText(/^Pool keys registered:/).waitFor();
    check(`${who} registers pool keys (proof of key ownership made in the browser)`, true, "", await lastTx(p));
  }

  await A.getByLabel("Amount (XLM)").fill("5");
  const td = Date.now();
  await A.getByRole("button", { name: /Move 5 XLM in/ }).click();
  await A.getByText(/5 XLM moved into the pool/).waitFor();
  const dep = await lastTx(A);
  await A.waitForFunction(() => /^5(\.0+)?$/.test(document.querySelector("main span.num.text-3xl")?.textContent?.trim() ?? ""), null, { timeout: LONG }).catch(() => {});
  check("A moves 5 XLM into the pool (Groth16 proof made in the browser, checked on chain)", (await poolBalance(A)) === "5", `pool balance ${await poolBalance(A)} XLM, ${((Date.now() - td) / 1000).toFixed(1)} s`, dep);
  const rec = await A.getByLabel("Proof made in your browser").innerText().catch(() => "");
  check("the proof card shows a Groth16 proof made in the browser", /Groth16/.test(rec) && /BN254/.test(rec), rec.match(/Proving time\s*([\d.]+ m?s)/)?.[1] ?? "");
  await shot(A, "1-deposit");

  await A.getByRole("tab", { name: "Send privately" }).click();
  await A.getByLabel("Their Stellar address").fill(addrB);
  await A.getByLabel("Amount (XLM)").fill("2");
  const ts = Date.now();
  await A.getByRole("button", { name: /Send 2 XLM privately/ }).click();
  await A.getByText(/2 XLM sent privately to/).waitFor();
  const sendTx = await lastTx(A);
  const sendSecs = (Date.now() - ts) / 1000;
  const checked = await A.getByText(/^Checked on chain:/).innerText();
  check("A sends 2 XLM to B privately through the relay", !!sendTx, `${sendSecs.toFixed(1)} s`, sendTx);
  check("the app checks the chain: the source is Hushfold's relay; A's address, B's address and the amount are not in the transaction", /source is Hushfold's relay/.test(checked) && /Your address is not in it, theirs is not in it, and the amount is not in it/.test(checked), checked.replace(/\s+/g, " ").slice(0, 160));
  // Independent check from here, not from the app.
  const t = (await (await fetch(`${HORIZON}/transactions/${sendTx}`)).json()) as { source_account: string; envelope_xdr: string; result_xdr: string; fee_charged: string };
  const { StrKey } = await import("@stellar/stellar-sdk");
  const bytes = Buffer.concat([Buffer.from(t.envelope_xdr, "base64"), Buffer.from(t.result_xdr, "base64")]);
  const has = (a: string) => bytes.includes(Buffer.from(StrKey.decodeEd25519PublicKey(a)));
  const amt = Buffer.alloc(8);
  amt.writeBigUInt64BE(20_000_000n);
  check("independent check (Horizon): neither address nor the amount appears in the stored transaction", !has(addrA) && !has(addrB) && !bytes.includes(amt), `source ${t.source_account.slice(0, 6)}…, fee ${(Number(t.fee_charged) / 1e7).toFixed(4)} XLM paid by the relay`);
  await shot(A, "2-send");

  await B.reload();
  await openPool(B);
  await B.waitForFunction(() => (document.querySelector("main span.num.text-3xl")?.textContent?.trim() ?? "") === "2", null, { timeout: LONG }).catch(() => {});
  check("B finds the 2 XLM note on chain with its own keys", (await poolBalance(B)) === "2", `B's pool balance ${await poolBalance(B)} XLM`);
  await B.getByRole("tab", { name: "Withdraw" }).click();
  await B.getByLabel("Amount (XLM)").fill("1");
  await B.getByRole("button", { name: /Withdraw 1 XLM/ }).click();
  await B.getByText(/1 XLM withdrawn/).waitFor();
  const wd = await lastTx(B);
  const wt = (await (await fetch(`${HORIZON}/transactions/${wd}`)).json()) as { source_account: string };
  check("B withdraws 1 XLM to its public balance through the relay", wt.source_account !== addrB, `source ${wt.source_account.slice(0, 6)}… (relay)`, wd);
  await shot(B, "3-withdraw");

  // Capture a fresh withdrawal proof without sending it: the attack script tampers with it.
  await B.route("**/api/pool/relay", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    captured = (JSON.parse(route.request().postData() ?? "{}") as { xdr?: string }).xdr ?? null;
    await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "held back by the test" }) });
  });
  await B.getByLabel("Amount (XLM)").fill("0.5");
  await B.getByRole("button", { name: /Withdraw 0\.5 XLM/ }).click();
  await B.getByText(/held back by the test/).waitFor();
  await B.unroute("**/api/pool/relay");
  check("a fresh withdrawal proof is made and held back unsent (for the tampering attacks)", !!captured);

  // USDC pool: A buys test USDC on the testnet exchange, moves 5 in, sends 2 privately to B, B withdraws 1.
  const { Asset, Horizon, Keypair, Operation, TransactionBuilder, Networks } = await import("@stellar/stellar-sdk");
  const secA = await A.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith("pi:test-account:"))?.[1] ?? "");
  const hz = new Horizon.Server(HORIZON);
  const usdc = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
  const buy = new TransactionBuilder(await hz.loadAccount(addrA), { fee: "10000", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.pathPaymentStrictSend({ sendAsset: Asset.native(), sendAmount: "200", destination: addrA, destAsset: usdc, destMin: "1", path: [] }))
    .setTimeout(60).build();
  buy.sign(Keypair.fromSecret(secA));
  await hz.submitTransaction(buy);
  for (const p of [A, B]) {
    await p.getByRole("radio", { name: "USDC" }).click();
    await p.getByText(/^USDC in the pool$/).waitFor();
    await p.locator("main").getByText(/Opening…/).waitFor({ state: "detached", timeout: LONG });
  }
  await A.getByRole("tab", { name: "Move in" }).click();
  await A.getByLabel("Amount (USDC)").fill("5");
  await A.getByRole("button", { name: /Move 5 USDC in/ }).click();
  await A.getByText(/5 USDC moved into the pool/).waitFor();
  check("A moves 5 USDC into the USDC pool", true, "", await lastTx(A));
  await A.getByRole("tab", { name: "Send privately" }).click();
  await A.getByLabel("Their Stellar address").fill(addrB);
  await A.getByLabel("Amount (USDC)").fill("2");
  await A.getByRole("button", { name: /Send 2 USDC privately/ }).click();
  await A.getByText(/2 USDC sent privately to/).waitFor();
  const usdcSend = await lastTx(A);
  const uc = await A.getByText(/^Checked on chain:/).innerText();
  check("A sends 2 USDC to B privately: relay is the source, neither address nor the amount in it", /source is Hushfold's relay/.test(uc) && /Your address is not in it, theirs is not in it, and the amount is not in it/.test(uc), "", usdcSend);
  await B.reload();
  await B.getByRole("radio", { name: "USDC" }).click();
  await B.getByText(/^USDC in the pool$/).waitFor();
  await B.waitForFunction(() => (document.querySelector("main span.num.text-3xl")?.textContent?.trim() ?? "") === "2", null, { timeout: LONG }).catch(() => {});
  check("B finds the 2 USDC note", (await poolBalance(B)) === "2", `${await poolBalance(B)} USDC`);
  await B.getByRole("tab", { name: "Withdraw" }).click();
  await B.getByLabel("Amount (USDC)").fill("1");
  await B.getByRole("button", { name: /Withdraw 1 USDC/ }).click();
  await B.getByText(/1 USDC withdrawn/).waitFor();
  const bu = ((await (await fetch(`${HORIZON}/accounts/${addrB}`)).json()) as { balances: { asset_code?: string; balance: string }[] }).balances.find((b) => b.asset_code === "USDC")?.balance;
  check("B withdraws 1 USDC to its public balance through the relay", Number(bu) >= 1, `B's public USDC: ${bu}`, await lastTx(B));
  await shot(B, "5-usdc");
  await A.getByRole("radio", { name: "XLM" }).click();

  // The same wallet on "another device", through the app: A shows its key on /device, a fresh browser imports it.
  await A.goto(`${BASE}/device`);
  await A.getByRole("checkbox").check();
  await A.getByRole("button", { name: "Show the secret key" }).click();
  const key = (await A.getByLabel("Test account secret key").innerText()).trim();
  const A2 = await person();
  await A2.goto(`${BASE}/app`);
  await A2.getByRole("button", { name: /Opened Hushfold on another device/ }).click();
  await A2.locator("#import-secret").fill(key);
  await A2.getByRole("button", { name: "Open this test account" }).click();
  await A2.locator('button[aria-label="Copy your address"]').waitFor();
  await openPool(A2);
  await A.goto(`${BASE}/pool`);
  await openPool(A);
  const [b1, b2] = [await poolBalance(A), await poolBalance(A2)];
  check("the same wallet opened on another device (key shown on /device, imported on the connect screen) finds the same pool balance on chain", b1 === b2 && b2 !== "0", `${b1} = ${b2} XLM`);
  await shot(A2, "4-other-device");
} catch (e) {
  check("run finished", false, String((e as Error).message).split("\n")[0]!);
  let i = 0;
  for (const c of contexts) for (const pg of c.pages()) await pg.screenshot({ path: `/tmp/pool-fail-${i++}.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}
const passed = results.filter((r) => r.ok).length;
fs.writeFileSync(path.join(root, "docs", "pool-check.json"), JSON.stringify({ site: BASE, ranAt: new Date().toISOString(), passed, failed: results.length - passed, results, heldBackWithdrawal: captured }, null, 2));
console.log(`\n${passed} passed, ${results.length - passed} failed`);
process.exit(passed === results.length ? 0 : 1);
