/**
 * Points the SDK's prover at bb.js served as native ESM from /vendor/bb
 * (copied there by scripts/prepare.mjs). bb.js resolves its wasm worker
 * relative to import.meta.url, so it cannot be bundled. Technique from the
 * MIT-licensed OpenZeppelin confidential token demo (lib/bb-loader.ts).
 */
import { setUltraHonkBackendLoader } from "stellar-confidential-token-sdk";

let registered = false;

export function ensureBrowserBackend(): void {
  if (registered || typeof window === "undefined") return;
  registered = true;
  // Built lazily with new Function so the bundler never rewrites this import().
  const nativeImport = new Function("url", "return import(url)") as (u: string) => Promise<Record<string, unknown>>;
  setUltraHonkBackendLoader(async () => (await nativeImport("/vendor/bb/index.js")).UltraHonkBackend as never);
}
