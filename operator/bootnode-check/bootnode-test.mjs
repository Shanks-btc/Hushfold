// Deposits into Hushfold's XLM pool, waits until the deposit is older than the short RPC keeps,
// then opens the same wallet in fresh browsers: through Hushfold's bootnode (should find the note)
// and without it (should fail).
import { chromium } from "playwright-core";
import { Keypair } from "@stellar/stellar-sdk";
import fs from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const POOL = JSON.parse(fs.readFileSync(here + "../../deployments/pools-testnet.json", "utf8")).pools[0].poolContractId;
const BOOTNODE = process.env.BOOTNODE ?? "http://localhost:3000/api/bootnode";
const A = Keypair.random();
await fetch(`https://friendbot.stellar.org/?addr=${A.publicKey()}`);
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
async function open(tag, opts) {
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  p.on("console", (m) => { const t = m.text(); if (t.startsWith("[spp]")) console.log(tag, t.slice(0, 200)); });
  await p.goto("http://localhost:4321/"); await p.waitForFunction(() => window.sppOpen);
  try {
    await p.evaluate(([s, o]) => window.sppOpen(s, null, o), [A.secret(), opts]);
    await p.evaluate((id) => window.sppPool(id), POOL);
    const b = await p.evaluate(() => window.sppDo("balance"));
    return b.result.balance;
  } catch (e) { return "ERROR " + String(e.message).slice(0, 160); }
}
const call = (p, ...a) => p.evaluate(([w, ...r]) => window.sppDo(w, ...r), a);
const ctx = await browser.newContext(); const p = await ctx.newPage();
await p.goto("http://localhost:4321/"); await p.waitForFunction(() => window.sppOpen);
await p.evaluate((s) => window.sppOpen(s), A.secret()); await p.evaluate((id) => window.sppPool(id), POOL);
const d = await call(p, "deposit", "30000000");
const ledger = (await (await fetch(`https://horizon-testnet.stellar.org/transactions/${d.result.hashes[0]}`)).json()).ledger;
console.log("deposited 3 XLM at ledger", ledger, d.result.hashes[0]);
const keep = Number(process.env.KEEP ?? 60);
for (;;) {
  const latest = (await (await fetch("https://horizon-testnet.stellar.org/ledgers?order=desc&limit=1")).json())._embedded.records[0].sequence;
  if (latest - keep > ledger + 5) break;
  await new Promise((r) => setTimeout(r, 15000));
}
console.log("the deposit is now older than the short RPC keeps");
const withB = await open("BOOT", { rpcUrl: "http://localhost:4322", bootnodeUrl: BOOTNODE });
const without = await open("NOBOOT", { rpcUrl: "http://localhost:4322" });
console.log("with the bootnode:", withB, "| without:", without);
const ok = withB === "30000000" && without.startsWith("ERROR");
fs.writeFileSync(here + "../../docs/bootnode-check.json", JSON.stringify({ ranAt: new Date().toISOString(), rpcKeepsLedgers: keep, deposit: { tx: d.result.hashes[0], ledger }, withBootnode: withB, withoutBootnode: without.split("\n")[0], passed: ok }, null, 2));
console.log(ok ? "PASS: the bootnode rebuilt the note the RPC no longer has; without it, sync fails" : "FAIL");
await browser.close();
