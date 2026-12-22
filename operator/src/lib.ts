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

export interface Deployment {
  network: string;
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  deployedAtLedger: number;
  inbox: string;
  usdc: string;
  usdcIssuer: string;
  ctoken: string;
  verifier: string;
  auditorRegistry: string;
  defaultAuditorId: number;
  pool: string;
  feeBps: number;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function loadDeployment(network = process.env.NETWORK ?? "testnet"): Deployment {
  return JSON.parse(fs.readFileSync(path.join(root, "deployments", `${network}.json`), "utf8"));
}

export function chainClient(d: Deployment): ChainClient {
  return new ChainClient({
    rpcUrl: d.rpcUrl,
    networkPassphrase: d.networkPassphrase,
    contracts: { token: d.ctoken, verifier: d.verifier, auditor: d.auditorRegistry },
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

/** Formats 7-decimal token units as USDC. */
export function usdc(units: bigint): string {
  const neg = units < 0n;
  const u = neg ? -units : units;
  const whole = u / 10_000_000n;
  const frac = (u % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
}
