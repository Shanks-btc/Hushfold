/**
 * Hushfold's private pools: Nethermind's Stellar Private Payments (Groth16
 * proofs on BN254, verified on chain by the pool's verifier contract),
 * deployed by Hushfold for XLM and USDC (`deployments/pools-testnet.json`).
 *
 * What the pool adds to the sealed balance: it hides WHO pays whom, not just
 * how much. A deposit is public (account and amount). A private send or a
 * withdrawal is submitted by Hushfold's relay, so the user's address is not in
 * the transaction at all; the proof, made in the browser, authorizes the spend
 * and binds where the money goes.
 *
 * Keys: the SDK derives the pool keys from a SEP-53 signature by the user's own
 * wallet, so the same wallet on another device gets the same keys and finds
 * the same notes on chain. Local notes live in an encrypted database in this
 * browser (OPFS); its random key is kept in this browser like the wallet's
 * other keys.
 */
import { Address } from "@stellar/stellar-sdk";
import type { AppSigner } from "@/lib/signers";
import POOLS from "@/lib/pool-deployment.json";
import { POOL_SERVICE_URL } from "@/lib/config";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Sdk = any;
type PrivatePool = any;
type Account = any;

export const POOL_DEPLOYMENT = POOLS;
export const POOL_PROOF_EVENT = "hushfold:pool-proof";
export interface PoolAsset {
  code: "XLM" | "USDC";
  pool: string;
  token: string;
  decimals: 7;
}
export const POOL_ASSETS: PoolAsset[] = POOLS.pools
  .filter((p) => p.enabled)
  .map((p) => ({ code: (p.asset.kind === "native" ? "XLM" : (p.asset as { code: string }).code) as "XLM" | "USDC", pool: p.poolContractId, token: p.tokenContractId, decimals: 7 }));
export const poolAsset = (code: string) => POOL_ASSETS.find((a) => a.code === code) ?? null;

const BASE = "/vendor/spp/";
let sdkP: Promise<Sdk> | null = null;
function sdk(): Promise<Sdk> {
  if (!sdkP) {
    // Loaded as native ESM so its workers resolve next to it; never bundled.
    const nativeImport = new Function("url", "return import(url)") as (u: string) => Promise<Sdk>;
    sdkP = nativeImport(`${BASE}js/index.js`).then(async (m) => {
      await m.default();
      return m;
    });
  }
  return sdkP;
}

const b64 = (u8: Uint8Array) => btoa(String.fromCharCode(...u8));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The user's wallet, in the SDK's signer shape. Used for privacy keys, key registration and deposits. */
function ownSigner(s: AppSigner) {
  return {
    getPublicKey: async () => s.publicKey,
    signMessage: async (message: string) => ({ signedMessage: b64(await s.signMessage(new TextEncoder().encode(message))), signerAddress: s.publicKey }),
    signTransaction: async (xdr: string) => ({ signedTxXdr: await s.sign(xdr), signerAddress: s.publicKey }),
    signAuthEntry: async () => {
      throw new Error("Hushfold signs pool transactions as their source; no separate authorization is needed");
    },
  };
}

/** The relay, in the SDK's signer shape: messages still come from the user's wallet; transactions are signed by the relay. */
function relaySigner(s: AppSigner, relay: string) {
  return {
    getPublicKey: async () => s.publicKey,
    signMessage: ownSigner(s).signMessage,
    signTransaction: async (xdr: string) => {
      const r = await fetch(`${POOL_SERVICE_URL}/pool/relay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ xdr }) });
      const j = (await r.json()) as { xdr?: string; error?: string };
      if (!r.ok || !j.xdr) throw new Error(`The relay refused: ${j.error ?? r.status}`);
      return { signedTxXdr: j.xdr, signerAddress: relay };
    },
    signAuthEntry: async () => {
      throw new Error("The relay signs only as the transaction source");
    },
  };
}

export interface PoolSession {
  address: string;
  relay: string;
  client: any;
  own: Account;
  relayed: Account;
  pools: Map<string, { own: PrivatePool; relayed: PrivatePool }>;
}

const sessions = new Map<string, Promise<PoolSession>>();

/** Opens (once per page and account) the pool client: storage, sync, and the account's privacy keys. */
export function openPool(signer: AppSigner, log: (m: string) => void = () => {}): Promise<PoolSession> {
  let p = sessions.get(signer.publicKey);
  if (!p) {
    p = open(signer, log);
    p.catch(() => sessions.delete(signer.publicKey));
    sessions.set(signer.publicKey, p);
  }
  return p;
}

async function open(signer: AppSigner, log: (m: string) => void): Promise<PoolSession> {
  const m = await sdk();
  const relayInfo = (await (await fetch(`${POOL_SERVICE_URL}/pool/relay`)).json()) as { relay?: string };
  if (!relayInfo.relay) throw new Error("The pool relay is not configured");
  // One encrypted database per browser (the SDK keeps each account's notes apart inside it).
  const keyName = `hf:pool-db:${POOLS.network}`;
  let raw = localStorage.getItem(keyName);
  const fresh = !raw;
  if (!raw) {
    raw = b64(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(keyName, raw);
  }
  const dbKey = unb64(raw);
  const circuitLock = await (await fetch(`${BASE}dist/circuits/circuits.json`)).json();
  log("Opening your private pool…");
  let storage;
  try {
    storage = await m.Storage.open({ keyProvider: () => dbKey, createNew: fresh });
  } catch (e) {
    if (fresh) localStorage.removeItem(keyName);
    throw new Error(`This browser's pool database couldn't be opened (${(e as Error).message}). Clearing this site's data starts it again; your notes come back from the chain.`);
  }
  const client = await m.Client.new({
    rpcUrl: POOLS.rpcUrl,
    storage,
    contractConfig: POOLS,
    circuitsBaseUrl: new URL(`${BASE}dist/circuits/`, location.href).href,
    circuitLock,
    bootnodeUrl: new URL(`${POOL_SERVICE_URL}/bootnode`, location.href).href,
  });
  log("Reading the pools' history…");
  await client.sync();
  client.prepareProvers?.().catch(() => {});
  const passphrase = POOLS.networkPassphrase;
  const own = await client.account({ networkPassphrase: passphrase }, ownSigner(signer));
  log("Deriving your pool keys from your wallet…");
  await own.derivePrivacyKeys();
  const relayed = await client.account({ networkPassphrase: passphrase, userAddress: signer.publicKey, signerAddress: relayInfo.relay }, relaySigner(signer, relayInfo.relay));
  await relayed.derivePrivacyKeys();
  return { address: signer.publicKey, relay: relayInfo.relay, client, own, relayed, pools: new Map() };
}

async function pools(s: PoolSession, code: string) {
  const a = poolAsset(code);
  if (!a) throw new Error(`No private pool for ${code}`);
  let p = s.pools.get(code);
  if (!p) {
    p = { own: await s.own.pool({ poolContract: a.pool }), relayed: await s.relayed.pool({ poolContract: a.pool }) };
    s.pools.set(code, p);
  }
  return p;
}

export interface PoolView {
  code: string;
  balance: bigint;
  pending: bigint;
  fee: bigint;
  registered: boolean;
  notes: { id: string; amount: bigint; spent: boolean; pending: boolean; ledger: number }[];
}

export async function poolView(s: PoolSession, code: string): Promise<PoolView> {
  await s.client.sync();
  const p = await pools(s, code);
  const [balance, pending, fee, registered, notes] = await Promise.all([p.own.balance(), p.own.pendingBalance(), p.own.fee(), s.own.isRegistered(), p.own.notes()]);
  return {
    code,
    balance: BigInt(balance),
    pending: BigInt(pending),
    fee: BigInt(fee),
    registered: Boolean(registered),
    notes: (notes as any[]).map((n) => ({ id: String(n.id), amount: BigInt(n.amount ?? 0), spent: Boolean(n.spent), pending: Boolean(n.pending), ledger: Number(n.createdAtLedger ?? 0) })),
  };
}

/** Times the SDK's proving stage for the proof receipt. */
async function timed<T>(what: string, circuit: string, run: () => Promise<T>): Promise<T> {
  const m = await sdk();
  let provingStart = 0;
  let provingMs = 0;
  const on = (e: Event) => {
    const d = (e as CustomEvent<{ stage: string }>).detail;
    const stage = String(d?.stage ?? "").toLowerCase();
    if (/prov/.test(stage) && !provingStart) provingStart = performance.now();
    else if (provingStart && !provingMs && !/prov/.test(stage)) provingMs = performance.now() - provingStart;
  };
  globalThis.addEventListener(m.TX_PROGRESS_EVENT, on);
  const t0 = performance.now();
  try {
    const r = await run();
    if (provingStart && !provingMs) provingMs = performance.now() - provingStart;
    window.dispatchEvent(new CustomEvent(POOL_PROOF_EVENT, { detail: { what, circuit, provingMs, totalMs: performance.now() - t0, at: Date.now() } }));
    return r;
  } finally {
    globalThis.removeEventListener(m.TX_PROGRESS_EVENT, on);
  }
}

function hashOf(r: any): string {
  const h = r?.hashes?.[r.hashes.length - 1] ?? r?.hash;
  if (r?.status && r.status !== "ok") throw new Error(`The pool transaction failed${h ? ` (${h})` : ""}: ${r.message ?? r.status}`);
  return String(h);
}

/** Registers the account's pool keys in the public key registry, so others can send to its Stellar address. User-signed. */
export async function registerKeys(s: PoolSession): Promise<string | null> {
  if (await s.own.isRegistered()) return null;
  return String(await timed("Pool key registration: you hold the keys you register", "keyOwnership", () => s.own.registerPublicKeys()));
}

/** Moves public tokens into the pool. Public: the account and amount show, as for any deposit. */
export async function deposit(s: PoolSession, code: string, amount: bigint): Promise<string> {
  const p = await pools(s, code);
  return hashOf(await timed("Pool deposit: a new note for exactly what you paid in", "policy_tx_2_2_B", () => p.own.deposit(amount)));
}

/** Private send through the relay: neither your address, theirs, nor the amount is in the transaction. */
export async function send(s: PoolSession, code: string, to: string, amount: bigint): Promise<string> {
  if (!/^G[A-Z2-7]{55}$/.test(to)) throw new Error("Enter a Stellar address (G…)");
  Address.fromString(to);
  const p = await pools(s, code);
  return hashOf(await timed("Private pool send: you own the notes you spend, they weren't spent before, and nothing is created from nothing", "policy_tx_2_2_B", () => p.relayed.transfer(to, amount)));
}

/** Withdrawal through the relay to a public address (your own by default). The amount and the receiving address are public. */
export async function withdraw(s: PoolSession, code: string, amount: bigint, to?: string): Promise<string> {
  const p = await pools(s, code);
  return hashOf(await timed("Pool withdrawal: you own the notes you spend, and the change stays private", "policy_tx_2_2_B", () => p.relayed.withdraw(amount, to ?? s.address)));
}

/** Whether `address` registered pool keys, so a private send can reach it. */
export async function canReceive(s: PoolSession, address: string): Promise<boolean> {
  try {
    await s.client.sync();
    const r = await s.client.recipientLookup(address);
    return Boolean(r?.entry);
  } catch {
    return false;
  }
}
