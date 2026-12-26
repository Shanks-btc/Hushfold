/**
 * 1. Copies @aztec/bb.js's browser build into public/vendor/bb. bb.js starts
 *    its wasm worker relative to import.meta.url, so it must be served intact
 *    rather than bundled (technique from the MIT-licensed OpenZeppelin
 *    confidential token demo, scripts/vendor-bb.mjs).
 * 2. Copies ../deployments/<network>.json into lib/deployment.json.
 */
import { cp, mkdir, copyFile } from "node:fs/promises";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const require = createRequire(import.meta.url);

const manifest = require.resolve("stellar-confidential-token-sdk/circuits/manifest.json");
const sdkDir = realpathSync(resolve(dirname(manifest), ".."));
let dir = dirname(createRequire(join(sdkDir, "package.json")).resolve("@aztec/bb.js"));
while (!(existsSync(join(dir, "package.json")) && JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === "@aztec/bb.js")) {
  const up = dirname(dir);
  if (up === dir) throw new Error("could not find @aztec/bb.js");
  dir = up;
}
const pinned = JSON.parse(readFileSync(join(sdkDir, "package.json"), "utf8")).dependencies["@aztec/bb.js"];
const version = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version;
if (version !== pinned) throw new Error(`bb.js ${version} found, SDK pins ${pinned}`);
await mkdir(join(app, "public", "vendor", "bb"), { recursive: true });
await cp(join(dir, "dest", "browser"), join(app, "public", "vendor", "bb"), { recursive: true });
console.log(`vendored @aztec/bb.js ${version}`);

const network = process.env.NEXT_PUBLIC_NETWORK ?? "testnet";
await copyFile(resolve(app, "..", "deployments", `${network}.json`), join(app, "lib", "deployment.json"));
console.log(`using deployments/${network}.json`);

// 3. The measured results shown on the landing page: the largest benchmark
//    run and every attack ever recorded (latest result per attack).
import { readdirSync, writeFileSync } from "node:fs";
const results = resolve(app, "..", "bench", "results");
const files = existsSync(results) ? readdirSync(results).filter((f) => f.endsWith(".json")).sort() : [];
let bench = null;
for (const f of files.filter((x) => !x.startsWith("attacks-") && !x.startsWith("proof-") && !x.startsWith("market-") && !x.startsWith("sponsor-") && !x.startsWith("pool-"))) {
  const r = JSON.parse(readFileSync(join(results, f), "utf8"));
  if (!bench || r.summary.payments > bench.summary.payments) bench = { file: f, summary: r.summary, sample: r.runs.slice(0, 3).map((x) => x.tx) };
}
const attacks = new Map();
for (const f of files.filter((x) => x.startsWith("attacks-"))) {
  for (const a of JSON.parse(readFileSync(join(results, f), "utf8")).results) {
    const prev = attacks.get(a.attack);
    if (!prev || a.tx || !prev.tx) attacks.set(a.attack, { ...a, file: f });
  }
}
const proofFile = files.filter((x) => x.startsWith("proof-")).pop();
const marketFile = files
  .filter((x) => x.startsWith("market-"))
  .map((f) => ({ f, ...JSON.parse(readFileSync(join(results, f), "utf8")) }))
  .sort((a, b) => b.summary.usdcPayments - a.summary.usdcPayments)[0];
const market = marketFile ? { file: marketFile.f, ...marketFile.summary } : null;
const proof = proofFile ? { file: proofFile, ...JSON.parse(readFileSync(join(results, proofFile), "utf8")) } : null;
writeFileSync(join(app, "lib", "measured.json"), JSON.stringify({ bench, attacks: [...attacks.values()], proof, market }, null, 1));
console.log(`measured: ${bench ? `${bench.summary.payments} payments from ${bench.file}` : "no benchmark"}, ${attacks.size} attacks, market ${market ? market.usdcPayments + " payments" : "none"}, proof ${proof ? `${proof.steps.filter((x) => x.ok).length}/${proof.steps.length} from ${proofFile}` : "none"}`);

// 4. Stellar Private Payments (the private pools): its browser SDK starts its
//    prover and storage workers relative to import.meta.url, so it is served
//    intact from public/vendor/spp rather than bundled. Only the circuits the
//    deployed pools use are copied (blocklist transactions and key
//    registration), with the circuits' LGPL notice and source bundle.
{
  const spp = realpathSync(join(app, "node_modules", "stellar-private-payments"));
  const out = join(app, "public", "vendor", "spp");
  await mkdir(join(out, "dist", "circuits"), { recursive: true });
  await cp(join(spp, "js"), join(out, "js"), { recursive: true });
  for (const f of ["stellar_private_payments_web.js", "stellar_private_payments_web_bg.wasm", "prover-threads.js", "LICENSE.txt"]) await copyFile(join(spp, "dist", f), join(out, "dist", f));
  await cp(join(spp, "dist", "workers"), join(out, "dist", "workers"), { recursive: true });
  await cp(join(spp, "dist", "licenses"), join(out, "dist", "licenses"), { recursive: true });
  const used = ["policy_tx_2_2_B", "keyOwnership", "selectiveDisclosure_1"];
  for (const stem of used) for (const ext of [".graph.bin", ".r1cs", "_proving_key.bin"]) await copyFile(join(spp, "dist", "circuits", stem + ext), join(out, "dist", "circuits", stem + ext));
  for (const f of ["circuits.json", "NOTICE.txt", "source-bundle.tar.gz"]) await copyFile(join(spp, "dist", "circuits", f), join(out, "dist", "circuits", f));
  // Hushfold's one addition to the SDK (noteWitness, for the proof-of-funds circuit):
  // rebuilt wasm and JS from vendor/spp-fork, laid over the npm package's files.
  const fork = resolve(app, "..", "vendor", "spp-fork", "dist");
  await cp(fork, join(out, "dist"), { recursive: true });
  await copyFile(resolve(app, "..", "vendor", "spp-fork", "hushfold-note-witness.patch"), join(out, "dist", "HUSHFOLD-MODIFICATIONS.patch"));
  await copyFile(resolve(app, "..", "deployments", `pools-${network}.json`), join(app, "lib", "pool-deployment.json"));
  // 5. Hushfold's own proof-of-funds circuit: witness generator and proving key, from circuits/build.
  const zk = join(app, "public", "zk");
  await mkdir(zk, { recursive: true });
  await copyFile(resolve(app, "..", "circuits", "build", "hushfoldFunds_js", "hushfoldFunds.wasm"), join(zk, "hushfoldFunds.wasm"));
  await copyFile(resolve(app, "..", "circuits", "build", "hushfoldFunds.zkey"), join(zk, "hushfoldFunds.zkey"));
  await copyFile(resolve(app, "..", "circuits", "build", "verification_key.json"), join(zk, "verification_key.json"));
  await copyFile(resolve(app, "..", "deployments", `funds-${network}.json`), join(app, "lib", "funds-deployment.json"));
  console.log(`vendored stellar-private-payments ${JSON.parse(readFileSync(join(spp, "package.json"), "utf8")).version} (circuits: ${used.join(", ")})`);
}
