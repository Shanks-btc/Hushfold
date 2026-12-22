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
