/**
 * Two ways to act as a Stellar account in the app:
 *
 * - Freighter, the Stellar browser wallet (the user's own account).
 * - A test account: a fresh testnet keypair created in this browser, funded by
 *   Friendbot, for trying the app without a wallet extension. Its secret key
 *   lives in this browser's localStorage, so it is only offered on testnet.
 *
 * Both implement the SDK's Signer (sign a transaction XDR) plus SEP-53 message
 * signing, which is what confidential keys are derived from.
 */
import { Asset, Horizon, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  isConnected,
  requestAccess,
  signMessage as freighterSignMessage,
  signTransaction as freighterSignTransaction,
} from "@stellar/freighter-api";
import { sep53Payload } from "stellar-confidential-token-sdk";
import type { Signer } from "stellar-confidential-token-sdk";
import { DEPLOYMENT } from "./config";
import { errMsg } from "./format";

export interface AppSigner extends Signer {
  kind: "freighter" | "test";
  /** Raw ed25519 signature over the SEP-53 payload of `message`. */
  signMessage(message: Uint8Array): Promise<Uint8Array>;
}

const TEST_KEY = `pi:test-account:${DEPLOYMENT.network}`;

export async function connectFreighter(): Promise<AppSigner> {
  const conn = await isConnected();
  if (!conn.isConnected) throw new Error("Freighter is not installed. Install it from freighter.app, or use a test account.");
  const access = await requestAccess();
  if (access.error) throw new Error(errMsg(access.error));
  const address = access.address;
  return {
    kind: "freighter",
    publicKey: address,
    async sign(xdr: string) {
      const r = await freighterSignTransaction(xdr, { networkPassphrase: DEPLOYMENT.networkPassphrase, address });
      if (r.error) throw new Error(errMsg(r.error));
      return r.signedTxXdr;
    },
    async signMessage(message: Uint8Array) {
      const text = new TextDecoder().decode(message);
      const r = await freighterSignMessage(text, { networkPassphrase: DEPLOYMENT.networkPassphrase, address });
      if (r.error) throw new Error(errMsg(r.error));
      if (r.signerAddress !== address) throw new Error(`Freighter signed with ${r.signerAddress}, expected ${address}`);
      const s = r.signedMessage as unknown;
      if (typeof s === "string") return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      if (s instanceof Uint8Array) return new Uint8Array(s);
      const data = (s as { data?: number[] })?.data;
      if (Array.isArray(data)) return Uint8Array.from(data);
      throw new Error("Freighter returned no usable signature");
    },
  };
}

function localSigner(kp: Keypair): AppSigner {
  return {
    kind: "test",
    publicKey: kp.publicKey(),
    async sign(xdr: string) {
      const tx = TransactionBuilder.fromXDR(xdr, DEPLOYMENT.networkPassphrase);
      tx.sign(kp);
      return tx.toXDR();
    },
    async signMessage(message: Uint8Array) {
      return new Uint8Array(kp.sign(Buffer.from(sep53Payload(message))));
    },
  };
}

export function existingTestAccount(): AppSigner | null {
  if (DEPLOYMENT.networkPassphrase !== Networks.TESTNET) return null;
  const s = typeof window === "undefined" ? null : localStorage.getItem(TEST_KEY);
  return s ? localSigner(Keypair.fromSecret(s)) : null;
}

/** Creates (or reuses) this browser's test account, funds it and adds a USDC trustline. */
export async function testAccount(log: (m: string) => void): Promise<AppSigner> {
  if (DEPLOYMENT.networkPassphrase !== Networks.TESTNET) throw new Error("Test accounts are testnet only");
  const existing = existingTestAccount();
  if (existing) return existing;
  const kp = Keypair.random();
  log("Funding a new test account with Friendbot…");
  const fb = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!fb.ok) throw new Error(`Friendbot failed (${fb.status})`);
  localStorage.setItem(TEST_KEY, kp.secret());
  const signer = localSigner(kp);
  for (const a of DEPLOYMENT.assets) if (a.issuer) await addTrustline(signer, a.code, log);
  return signer;
}

/** Uses a test account made on another device: its secret key, pasted. */
export function importTestAccount(secret: string): AppSigner {
  if (DEPLOYMENT.networkPassphrase !== Networks.TESTNET) throw new Error("Test accounts are testnet only");
  let kp: Keypair;
  try {
    kp = Keypair.fromSecret(secret.trim());
  } catch {
    throw new Error("That is not a Stellar secret key (it starts with S and has 56 characters)");
  }
  localStorage.setItem(TEST_KEY, kp.secret());
  return localSigner(kp);
}

/** This browser's test account secret, to open the same wallet on another device. */
export function testAccountSecret(): string | null {
  return typeof window === "undefined" ? null : localStorage.getItem(TEST_KEY);
}

export function forgetTestAccount(): void {
  localStorage.removeItem(TEST_KEY);
}

/** Adds a trustline to an issued asset (USDC, EURC) so the account can hold it publicly. */
export async function addTrustline(signer: Signer, code: string, log: (m: string) => void): Promise<void> {
  const def = DEPLOYMENT.assets.find((a) => a.code === code);
  if (!def?.issuer) return;
  const horizon = new Horizon.Server(DEPLOYMENT.horizonUrl);
  const account = await horizon.loadAccount(signer.publicKey);
  const has = account.balances.some((b) => "asset_code" in b && b.asset_code === code && "asset_issuer" in b && b.asset_issuer === def.issuer);
  if (has) return;
  log(`Adding a ${code} trustline…`);
  const tx = new TransactionBuilder(account, { fee: "1000", networkPassphrase: DEPLOYMENT.networkPassphrase })
    .addOperation(Operation.changeTrust({ asset: new Asset(code, def.issuer) }))
    .setTimeout(120)
    .build();
  const signed = TransactionBuilder.fromXDR(await signer.sign(tx.toXDR()), DEPLOYMENT.networkPassphrase);
  await horizon.submitTransaction(signed);
}
