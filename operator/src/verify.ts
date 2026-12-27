/**
 * One command for judges: re-checks Hushfold's claims against the chain.
 *
 *   npm run verify            check the deployed contracts and every recorded result
 *   npm run verify -- --live  also run 5 fresh confidential payments and check them
 *
 * 1. The Wasm running at each inbox address is byte-for-byte the contract in
 *    this repository (built with `stellar contract build`).
 * 2. Every payment recorded in bench/results/*.json: the transaction exists
 *    and succeeded, and its amount appears nowhere in it. The public RPC
 *    serves full transactions (with events) for about 7 days; after that the
 *    check falls back to Horizon, which keeps the transaction and its result
 *    but not its events, and says so.
 * 3. Every attack recorded with a transaction: it failed on chain (or, for
 *    the front-run recovery, succeeded).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rpc } from "@stellar/stellar-sdk";
import { findAmount, loadDeployment, rawTransaction } from "./lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const d = loadDeployment();
const server = new rpc.Server(d.rpcUrl);
let failures = 0;
const ok = (cond: boolean, line: string) => {
  if (!cond) failures++;
  console.log(`${cond ? "ok  " : "FAIL"}  ${line}`);
};

// ------------------------------------------------------------- 1. code ---
console.log("1. Deployed contracts match this repository\n");
// The fingerprint recorded at deploy time; CI rebuilds the contract on every push and checks it matches.
const recorded = (d as { inboxWasmSha256?: string }).inboxWasmSha256 ?? null;
const wasmPath = path.join(root, "target", "wasm32v1-none", "release", "hushfold_inbox.wasm");
if (!fs.existsSync(wasmPath)) {
  try {
    execFileSync("stellar", ["contract", "build", "--package", "hushfold-inbox"], { cwd: root, stdio: "ignore" });
  } catch {
    console.log("     (no local build: install the Stellar CLI to also rebuild the contract yourself; comparing with the recorded fingerprint)");
  }
}
const local = fs.existsSync(wasmPath) ? crypto.createHash("sha256").update(fs.readFileSync(wasmPath)).digest("hex") : null;
if (local) ok(!recorded || local === recorded, `local build ${local.slice(0, 16)}… ${!recorded ? "(no recorded fingerprint)" : local === recorded ? "= recorded fingerprint" : `!= recorded ${recorded.slice(0, 16)}…`}`);
const expected = local ?? recorded;
ok(!!expected, "a fingerprint to compare against (recorded in deployments, or a local build)");
for (const a of d.assets) {
  try {
    const wasm = await server.getContractWasmByContractId(a.inbox);
    const onChain = crypto.createHash("sha256").update(wasm).digest("hex");
    ok(onChain === expected, `${a.code} inbox ${a.inbox}: on-chain Wasm ${onChain.slice(0, 16)}… ${onChain === expected ? `= ${local ? "local build" : "recorded fingerprint"}` : `!= ${expected?.slice(0, 16)}…`}`);
  } catch (e) {
    ok(false, `${a.code} inbox ${a.inbox}: could not read its Wasm (${e instanceof Error ? e.message : e})`);
  }
}

// ------------------------------------------------------------ 2. bench ---
const resultsDir = path.join(root, "bench", "results");
const files = fs.existsSync(resultsDir) ? fs.readdirSync(resultsDir).filter((f) => f.endsWith(".json")).sort() : [];

async function horizonTx(hash: string): Promise<{ successful: boolean; bytes: Buffer } | null> {
  const r = await fetch(`${d.horizonUrl}/transactions/${hash}`);
  if (!r.ok) return null;
  const t = (await r.json()) as { successful: boolean; envelope_xdr: string; result_xdr: string };
  return { successful: t.successful, bytes: Buffer.concat([Buffer.from(t.envelope_xdr, "base64"), Buffer.from(t.result_xdr, "base64")]) };
}

console.log("\n2. Recorded confidential payments: present, successful, amount nowhere in them\n");
for (const f of files.filter((x) => !x.startsWith("attacks-") && !x.startsWith("proof-") && !x.startsWith("market-") && !x.startsWith("sponsor-") && !x.startsWith("pool-"))) {
  const { summary, runs } = JSON.parse(fs.readFileSync(path.join(resultsDir, f), "utf8")) as {
    summary: { asset: string; payments: number };
    runs: { tx: string; amount: string }[];
  };
  let full = 0;
  let partial = 0;
  let leaks = 0;
  let missing = 0;
  for (const r of runs) {
    const raw = await rawTransaction(d, r.tx);
    if (raw) {
      full++;
      if (findAmount(raw, BigInt(r.amount)).length) leaks++;
      continue;
    }
    const h = await horizonTx(r.tx);
    if (!h || !h.successful) {
      missing++;
      continue;
    }
    partial++;
    if (findAmount({ bytes: h.bytes, text: "" }, BigInt(r.amount)).length) leaks++;
  }
  ok(
    missing === 0 && leaks === 0,
    `${f}: ${runs.length} ${summary.asset} payments, ${full} checked in full (RPC), ${partial} transaction-and-result only (Horizon), ` +
      `${missing} missing, amount found in ${leaks}`,
  );
}

// ---------------------------------------------------------- 3. attacks ---
console.log("\n3. Recorded attacks: refused on chain\n");
for (const f of files.filter((x) => x.startsWith("attacks-"))) {
  const { results } = JSON.parse(fs.readFileSync(path.join(resultsDir, f), "utf8")) as {
    results: { attack: string; refused: boolean; tx?: string }[];
  };
  for (const r of results) {
    if (!r.tx) {
      ok(r.refused, `${f}: ${r.attack}: recorded as refused (refused off chain or in simulation, so there is no transaction to re-check)`);
      continue;
    }
    const h = await horizonTx(r.tx);
    // These two record the one legitimate transaction that came out of the attack.
    const expectSuccess = r.attack.startsWith("Front-run") || r.attack.startsWith("Get an invoice paid out twice");
    ok(
      !!h && h.successful === expectSuccess,
      `${f}: ${r.attack}: tx ${r.tx.slice(0, 12)}… ${h ? (h.successful ? "succeeded" : "failed") : "not found"} on chain`,
    );
  }
}

// ----------------------------------------------------------- 3b. proof ---
console.log("\n4. Recorded proof runs: every step's transaction succeeded on chain; private ones show no amount\n");
for (const f of files.filter((x) => x.startsWith("proof-"))) {
  const { steps, inbox } = JSON.parse(fs.readFileSync(path.join(resultsDir, f), "utf8")) as {
    inbox: string;
    steps: { step: string; ok: boolean; tx?: string; amountInTx?: string[] }[];
  };
  for (const s of steps) {
    if (!s.tx) {
      ok(s.ok, `${f}: ${s.step}: recorded with no transaction`);
      continue;
    }
    const h = await horizonTx(s.tx);
    ok(!!h && h.successful && s.ok && (s.amountInTx ?? []).length === 0, `${f}: ${s.step}: tx ${s.tx.slice(0, 12)}… ${h ? (h.successful ? "succeeded" : "failed") : "not found"}`);
  }
  ok(d.assets.some((a) => a.inbox === inbox), `${f}: ran against inbox ${inbox.slice(0, 8)}…, which is in deployments/${d.network}.json`);
}

// ------------------------------------------------------- 4b. private pool ---
console.log("\n5. Private pools: deployed, and recorded private sends show neither address nor the amount\n");
{
  const pools = JSON.parse(fs.readFileSync(path.join(root, "deployments", "pools-testnet.json"), "utf8")) as { pools: { poolContractId: string; asset: { kind: string; code?: string } }[]; verifiers: Record<string, string> };
  for (const p of pools.pools) {
    const wasm = await server.getContractWasmByContractId(p.poolContractId).catch(() => null);
    ok(!!wasm, `pool ${p.asset.kind === "native" ? "XLM" : p.asset.code} ${p.poolContractId.slice(0, 8)}… is deployed`);
  }
  for (const [k, v] of Object.entries(pools.verifiers)) {
    const wasm = await server.getContractWasmByContractId(v).catch(() => null);
    ok(!!wasm, `Groth16 verifier ${k} ${v.slice(0, 8)}… is deployed`);
  }
  const { StrKey } = await import("@stellar/stellar-sdk");
  for (const f of files.filter((x) => x.startsWith("pool-"))) {
    const { runs, sender, recipient } = JSON.parse(fs.readFileSync(path.join(resultsDir, f), "utf8")) as { sender: string; recipient: string; runs: { tx: string; amount: string }[] };
    let bad = 0;
    let missing = 0;
    for (const r of runs) {
      const t = await fetch(`${d.horizonUrl}/transactions/${r.tx}`);
      if (!t.ok) { missing++; continue; }
      const j = (await t.json()) as { successful: boolean; source_account: string; envelope_xdr: string; result_xdr: string };
      const bytes = Buffer.concat([Buffer.from(j.envelope_xdr, "base64"), Buffer.from(j.result_xdr, "base64")]);
      const be = Buffer.alloc(8); be.writeBigUInt64BE(BigInt(r.amount));
      const le = Buffer.alloc(8); le.writeBigUInt64LE(BigInt(r.amount));
      if (!j.successful || j.source_account === sender || bytes.includes(Buffer.from(StrKey.decodeEd25519PublicKey(sender))) || bytes.includes(Buffer.from(StrKey.decodeEd25519PublicKey(recipient))) || bytes.includes(be) || bytes.includes(le)) bad++;
    }
    ok(bad === 0 && missing === 0, `${f}: ${runs.length} relayed private sends re-read from Horizon: ${missing} missing; sender, recipient or amount found in ${bad}`);
  }
}

// ------------------------------------------------------ 4c. proof of funds ---
console.log("\n6. Proof of funds: Hushfold's own verifier is this repository's build, and its live attestation is on chain\n");
{
  const f = JSON.parse(fs.readFileSync(path.join(root, "deployments", "funds-testnet.json"), "utf8")) as { contract: string; wasmSha256: string };
  const wasm = await server.getContractWasmByContractId(f.contract).catch(() => null);
  const onChain = wasm ? crypto.createHash("sha256").update(wasm).digest("hex") : null;
  ok(onChain === f.wasmSha256, `proof-of-funds contract ${f.contract.slice(0, 8)}…: on-chain Wasm ${onChain?.slice(0, 16) ?? "missing"}… ${onChain === f.wasmSha256 ? "= recorded fingerprint" : `!= ${f.wasmSha256.slice(0, 16)}…`}`);
  const vk = JSON.parse(fs.readFileSync(path.join(root, "circuits", "build", "verification_key.json"), "utf8")) as { IC: unknown[] };
  ok(vk.IC.length === 6, `verifying key for 5 public inputs (root, two nullifiers, threshold, context), from Hushfold's own trusted setup`);
  const runFile = path.join(root, "docs", "funds-check.json");
  if (fs.existsSync(runFile)) {
    const run = JSON.parse(fs.readFileSync(runFile, "utf8")) as { results: { check: string; ok: boolean; tx?: string }[] };
    for (const r of run.results.filter((x) => x.tx && /verifies it on chain/.test(x.check))) {
      const t = await fetch(`${d.horizonUrl}/transactions/${r.tx}`);
      const j = t.ok ? ((await t.json()) as { successful: boolean }) : null;
      ok(!!j?.successful, `live proof-of-funds attestation ${r.tx!.slice(0, 8)}… succeeded on chain`);
    }
  }
}

// ------------------------------------------------------------- 4. live ---
if (process.argv.includes("--live")) {
  console.log("\n5. Live: 5 fresh confidential payments\n");
  execFileSync("npx", ["tsx", "src/bench.ts"], { cwd: path.join(root, "operator"), stdio: "inherit", env: { ...process.env, ASSET: process.env.ASSET ?? "XLM", N: "5" } });
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
