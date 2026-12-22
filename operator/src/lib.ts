/**
 * Shared helpers for the operator scripts: deployment config, a chain client,
 * and confidential keys derived from a Stellar secret key the same way the
 * browser app derives them from a wallet signature (SEP-53 signer root, see
 * stellar-confidential docs/sdk/key-derivation.md). The same account therefore
 * gets the same confidential keys from the CLI and from the app.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import {
  ChainClient,
  addressToField,
  deriveKeys,
  deriveSk,
  keypairSigner,
  sep53Payload,
  skSigningMessage,
  type KeyPair,
  type Signer,
} from "stellar-confidential-token-sdk";

export interface Asset {
  code: string;
  issuer: string | null;
  /** The asset's Stellar Asset Contract. */
  sac: string;
  /** The OpenZeppelin confidential token wrapping it. */
  ctoken: string;
  inbox: string;
  deployedAtLedger: number;
  /** First ledger to rebuild confidential balances from. */
  syncFromLedger: number;
  feeBps: number;
  decimals: number;
  crossChain: boolean;
}

export interface Deployment {
  network: string;
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  verifier: string;
  auditorRegistry: string;
  defaultAuditorId: number;
  pool: string;
  assets: Asset[];
}

export function assetOf(d: Deployment, code = process.env.ASSET ?? "USDC"): Asset {
  const a = d.assets.find((x) => x.code === code.toUpperCase());
  if (!a) throw new Error(`no asset ${code} in this deployment (have ${d.assets.map((x) => x.code).join(", ")})`);
  return a;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function loadDeployment(network = process.env.NETWORK ?? "testnet"): Deployment {
  return JSON.parse(fs.readFileSync(path.join(root, "deployments", `${network}.json`), "utf8"));
}

export function chainClient(d: Deployment, a: Asset): ChainClient {
  return new ChainClient({
    rpcUrl: d.rpcUrl,
    networkPassphrase: d.networkPassphrase,
    contracts: { token: a.ctoken, verifier: d.verifier, auditor: d.auditorRegistry },
  } as never);
}

/** Confidential keys for `kp` on `token`, from its SEP-53 signature root. */
export function confidentialKeys(kp: Keypair, token: string): KeyPair {
  const message = skSigningMessage(token, kp.publicKey());
  const rootSig = kp.sign(Buffer.from(sep53Payload(message)));
  const { sk } = deriveSk(new Uint8Array(rootSig), token, kp.publicKey());
  return deriveKeys(sk, addressToField(token));
}

export function signerFor(kp: Keypair, d: Deployment): Signer {
  return keypairSigner(kp.secret(), d.networkPassphrase);
}

/** Reads a secret key from an environment variable, never from argv. */
export function secretFromEnv(name: string): Keypair {
  const s = process.env[name];
  if (!s) throw new Error(`set ${name} to the account's secret key (S...)`);
  return Keypair.fromSecret(s);
}

/** Formats 7-decimal token units. */
export function amount(units: bigint): string {
  const neg = units < 0n;
  const u = neg ? -units : units;
  const whole = u / 10_000_000n;
  const frac = (u % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
}
