/**
 * Helpers for paying the inbox from another chain with Circle CCTP V2.
 *
 * The sender calls TokenMessengerV2.depositForBurnWithHook on their chain
 * with destinationDomain 27 (Stellar), mintRecipient and destinationCaller set
 * to Circle's CctpForwarder, and hookData that tells the forwarder to forward
 * to this inbox, followed by our payload (a G... account or an invoice id).
 */
import { StrKey } from "@stellar/stellar-sdk";
import { DEPLOYMENT, type Asset } from "./config";
import { invoke, type Sent } from "./soroban";
import type { Signer } from "stellar-confidential-token-sdk";
import { nativeToScVal } from "@stellar/stellar-sdk";

export const IRIS = "https://iris-api-sandbox.circle.com";

export function forwarderBytes32(): string {
  return "0x" + Buffer.from(StrKey.decodeContract(DEPLOYMENT.cctp.forwarder)).toString("hex");
}

/** hookData: 24 zero bytes, u32 hook version 0, u32 length, inbox strkey, payload. */
export function hookData(asset: Asset, recipient: { account: string } | { invoice: string }): string {
  const inbox = Buffer.from(asset.inbox, "utf8");
  const payload = "account" in recipient ? Buffer.from(recipient.account, "utf8") : Buffer.from(recipient.invoice, "hex");
  const b = Buffer.alloc(32 + inbox.length + payload.length);
  b.writeUInt32BE(0, 24);
  b.writeUInt32BE(inbox.length, 28);
  inbox.copy(b, 32);
  payload.copy(b, 32 + inbox.length);
  return "0x" + b.toString("hex");
}

/** Fetches Circle's attestation for a burn on `sourceDomain`. */
export async function fetchAttestation(sourceDomain: number, txHash: string): Promise<{ message: string; attestation: string } | null> {
  const r = await fetch(`${IRIS}/v2/messages/${sourceDomain}?transactionHash=${txHash}`);
  if (!r.ok) return null;
  const j = (await r.json()) as { messages?: { status: string; message: string; attestation: string }[] };
  const m = j.messages?.[0];
  if (!m || m.status !== "complete" || !m.attestation || m.attestation === "PENDING") return null;
  return { message: m.message, attestation: m.attestation };
}

/** Relays an attested message into the inbox (anyone may do this). */
export async function relay(signer: Signer, asset: Asset, message: string, attestation: string): Promise<Sent> {
  const hex = (s: string) => nativeToScVal(Buffer.from(s.replace(/^0x/, ""), "hex"));
  return invoke(signer, asset.inbox, "relay", [hex(message), hex(attestation)]);
}

/** CCTP domains with a route to Stellar on testnet that we list in the UI. */
export const SOURCE_DOMAINS: { id: number; name: string; tested: boolean }[] = [
  { id: 26, name: "Arc testnet", tested: true },
  { id: 0, name: "Ethereum Sepolia", tested: false },
  { id: 6, name: "Base Sepolia", tested: false },
  { id: 3, name: "Arbitrum Sepolia", tested: false },
];
