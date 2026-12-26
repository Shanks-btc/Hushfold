/**
 * View keys. The Confidential Tokens protocol gives every account a viewing key
 * per token, vk = Poseidon2(VIEWING_KEY, sk, token), separate from the spending
 * secret sk. vk opens the account's balance and the amount of every payment it
 * sent or received; it cannot make a proof, so it cannot spend. The account's
 * public viewing key (vk·H) is stored on chain, so a view key can be checked
 * against the account before anything is shown.
 *
 * Code: "hf-view:" + base64url(JSON { a: address, t: asset code, c: token contract, k: vk hex }).
 * A view key can't be revoked: whoever holds it can read that account's activity
 * in that token from then on, including new payments.
 */
import { H, MemoryStore, StateEngine, addressToField, scalarMul, type KeyPair } from "stellar-confidential-token-sdk";
import { archive } from "@/lib/archive";
import { ASSETS, type Asset } from "@/lib/config";

export const VIEW_PREFIX = "hf-view:";
export interface ViewKeyData {
  address: string;
  asset: string;
  token: string;
  vk: bigint;
}

const b64u = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));

export function encodeViewKey(d: ViewKeyData): string {
  return VIEW_PREFIX + b64u(JSON.stringify({ a: d.address, t: d.asset, c: d.token, k: d.vk.toString(16) }));
}

export function decodeViewKey(code: string): ViewKeyData {
  const t = code.trim();
  if (!t.startsWith(VIEW_PREFIX)) throw new Error("That is not a Hushfold view key (it starts with hf-view:)");
  let o: { a?: string; t?: string; c?: string; k?: string };
  try {
    o = JSON.parse(unb64u(t.slice(VIEW_PREFIX.length)));
  } catch {
    throw new Error("This view key is cut off or changed. Ask for it again.");
  }
  if (!o.a || !/^G[A-Z2-7]{55}$/.test(o.a) || !o.t || !o.c || !o.k || !/^[0-9a-f]{1,64}$/.test(o.k)) throw new Error("This view key is incomplete. Ask for it again.");
  return { address: o.a, asset: o.t, token: o.c, vk: BigInt("0x" + o.k) };
}

export interface OpenedView {
  data: ViewKeyData;
  asset: Asset;
  keys: KeyPair;
  engine: StateEngine;
  auditorId: number;
}

/**
 * Checks a view key against the chain and returns a read-only engine for it.
 * Refuses a key for another deployment, an unregistered account, or a key whose
 * public half isn't the one the account registered.
 */
export async function openViewKey(code: string): Promise<OpenedView> {
  const data = decodeViewKey(code);
  const asset = ASSETS.find((a) => a.code === data.asset && a.ctoken === data.token);
  if (!asset) throw new Error(`This view key is for a token Hushfold doesn't run (${data.asset} at ${data.token.slice(0, 6)}…).`);
  const { clientFor } = await import("@/lib/wallet");
  const client = clientFor(asset);
  const rec = await client.confidentialBalance(data.address);
  if (!rec) throw new Error(`That account has no hidden ${asset.code} balance.`);
  if (!scalarMul(data.vk, H).equals(rec.viewingPublicKey)) throw new Error(`This is not ${data.address.slice(0, 4)}…${data.address.slice(-4)}'s view key: it doesn't match the viewing key the account registered on chain.`);
  // No spending secret: sk is 0, so no proof made from these keys can pass. Only vk is used to read.
  const keys: KeyPair = { sk: 0n, vk: data.vk, Y: rec.spendingKey, PVK: rec.viewingPublicKey, addrF: addressToField(asset.ctoken) };
  const engine = new StateEngine({ client, store: new MemoryStore(), keys, address: data.address, fromLedger: asset.syncFromLedger, indexer: archive });
  return { data, asset, keys, engine, auditorId: rec.auditorId };
}
