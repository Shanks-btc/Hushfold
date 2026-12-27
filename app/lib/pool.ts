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
import { Keypair } from "@stellar/stellar-sdk";
import { keypairSigner, type AppSigner } from "@/lib/signers";
import POOLS from "@/lib/pool-deployment.json";
import FUNDS from "@/lib/funds-deployment.json";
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

interface PoolClient {
  m: Sdk;
  client: any;
  relay: string;
}

let clientP: Promise<PoolClient> | null = null;

/** Opens (once per page) the SDK client: this browser's encrypted note database, the circuits and the relay address. */
export function poolClient(log: (m: string) => void = () => {}): Promise<PoolClient> {
  if (!clientP) {
    clientP = openClient(log);
    clientP.catch(() => (clientP = null));
  }
  return clientP;
}

async function openClient(log: (m: string) => void): Promise<PoolClient> {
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
  log("Opening the private pool…");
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
  return { m, client, relay: relayInfo.relay };
}

const sessions = new Map<string, Promise<PoolSession>>();

/** Opens (once per page and account) the account's pool session: its privacy keys, for its own and relayed transactions. */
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
  const { client, relay } = await poolClient(log);
  const passphrase = POOLS.networkPassphrase;
  const own = await client.account({ networkPassphrase: passphrase }, ownSigner(signer));
  log("Deriving your pool keys from your wallet…");
  await own.derivePrivacyKeys();
  const relayed = await client.account({ networkPassphrase: passphrase, userAddress: signer.publicKey, signerAddress: relay }, relaySigner(signer, relay));
  await relayed.derivePrivacyKeys();
  return { address: signer.publicKey, relay, client, own, relayed, pools: new Map() };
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

/* ------------------------------------------------------------------ */
/* Claim links: pay anyone privately, with no account and no address.  */
/* ------------------------------------------------------------------ */

/**
 * A claim link holds a fresh keypair made for this one payment. The sender
 * derives that keypair's pool keys and sends to them privately (through the
 * relay, so neither side's address is in the transaction); nothing is
 * registered on chain. Whoever opens the link derives the same keys, finds the
 * note, and withdraws it to any address, or moves it into their own pool, again
 * through the relay. The secret lives only in the link's fragment (after `#`),
 * which browsers never send to a server. Until it is claimed, the sender can
 * take it back the same way.
 */
export const LINK_PREFIX = "hf-claim:";

export interface ClaimLink {
  secret: string;
  code: "XLM" | "USDC";
  amount: string;
  hash: string;
  at: number;
}

const b64u = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));

export function encodeLink(l: { secret: string; code: string; amount: string }): string {
  return LINK_PREFIX + b64u(JSON.stringify({ v: 1, s: l.secret, c: l.code, n: l.amount }));
}

export function decodeLink(text: string): { secret: string; code: "XLM" | "USDC"; amount: bigint } {
  let t = text.trim();
  const at = t.indexOf(LINK_PREFIX);
  if (at < 0) throw new Error("That isn't a Hushfold claim link");
  t = decodeURIComponent(t.slice(at + LINK_PREFIX.length));
  let j: { v?: number; s?: string; c?: string; n?: string };
  try {
    j = JSON.parse(unb64u(t));
  } catch {
    throw new Error("This claim link is damaged: copy the whole link again");
  }
  if (j.v !== 1 || !j.s || !j.c || !j.n || !/^\d{1,20}$/.test(j.n) || !poolAsset(j.c)) throw new Error("This claim link is damaged: copy the whole link again");
  try {
    Keypair.fromSecret(j.s);
  } catch {
    throw new Error("This claim link is damaged: copy the whole link again");
  }
  return { secret: j.s, code: j.c as "XLM" | "USDC", amount: BigInt(j.n) };
}

export const linkUrl = (l: { secret: string; code: string; amount: string }) => `${location.origin}/claim#${encodeLink(l)}`;

const LINKS_KEY = (owner: string) => `hf:pool-links:${POOLS.network}:${owner}`;

/** Links this account made in this browser, newest first (kept so it can take back an unclaimed one). */
export function savedLinks(owner: string): ClaimLink[] {
  try {
    return JSON.parse(localStorage.getItem(LINKS_KEY(owner)) ?? "[]") as ClaimLink[];
  } catch {
    return [];
  }
}

function saveLink(owner: string, l: ClaimLink) {
  localStorage.setItem(LINKS_KEY(owner), JSON.stringify([l, ...savedLinks(owner)].slice(0, 50)));
}

export function forgetLink(owner: string, secret: string) {
  localStorage.setItem(LINKS_KEY(owner), JSON.stringify(savedLinks(owner).filter((l) => l.secret !== secret)));
}

export interface LinkSession {
  address: string;
  code: "XLM" | "USDC";
  relay: string;
  client: any;
  account: Account;
  pool: PrivatePool;
  keys: { note: string; enc: string };
}

const linkSessions = new Map<string, Promise<LinkSession>>();

/** Opens the pool account inside a link. Every transaction it makes goes through the relay. */
export function openLink(secret: string, code: "XLM" | "USDC", log: (m: string) => void = () => {}): Promise<LinkSession> {
  const k = `${secret}:${code}`;
  let p = linkSessions.get(k);
  if (!p) {
    p = (async () => {
      const kp = Keypair.fromSecret(secret);
      const { client, relay } = await poolClient(log);
      const a = poolAsset(code)!;
      const signer = keypairSigner(kp);
      // The SDK derives privacy keys only through the owner's own session; the relayed session then reuses them.
      const owner = await client.account({ networkPassphrase: POOLS.networkPassphrase, userAddress: kp.publicKey() }, ownSigner(signer));
      const keys = await owner.derivePrivacyKeys();
      const account = await client.account({ networkPassphrase: POOLS.networkPassphrase, userAddress: kp.publicKey(), signerAddress: relay }, relaySigner(signer, relay));
      await account.derivePrivacyKeys();
      const pool = await account.pool({ poolContract: a.pool });
      return { address: kp.publicKey(), code, relay, client, account, pool, keys: { note: String(keys.notePublicKey), enc: String(keys.encryptionPublicKey) } };
    })();
    p.catch(() => linkSessions.delete(k));
    linkSessions.set(k, p);
  }
  return p;
}

export interface LinkState {
  balance: bigint;
  pending: bigint;
  /** What a claim can send after the pool fee. */
  claimable: bigint;
  /** A note reached this link and has been spent: it was claimed (or taken back). */
  claimed: boolean;
  fee: bigint;
}

export async function linkState(l: LinkSession): Promise<LinkState> {
  await l.client.sync();
  const [balance, pending, fee, notes] = await Promise.all([l.pool.balance(), l.pool.pendingBalance(), l.pool.fee(), l.pool.notes()]);
  const live = (notes as any[]).filter((n) => BigInt(n.amount ?? 0) > 0n);
  const bal = BigInt(balance);
  const f = BigInt(fee);
  const claimable = bal > f ? BigInt(await l.pool.maxSpend()) : 0n;
  return { balance: bal, pending: BigInt(pending), claimable, claimed: bal === 0n && live.length > 0 && live.every((n) => n.spent), fee: f };
}

/** Sends `amount` privately into a new claim link. Returns the link and the transaction. */
export async function createLink(s: PoolSession, code: "XLM" | "USDC", amount: bigint): Promise<{ url: string; hash: string; link: ClaimLink; address: string }> {
  const secret = Keypair.random().secret();
  const l = await openLink(secret, code);
  const p = await pools(s, code);
  const hash = hashOf(await timed("Private send to a claim link: you own the notes you spend, they weren't spent before, and nothing is created from nothing", "policy_tx_2_2_B", () => p.relayed.transferToKeys(l.keys.note, l.keys.enc, amount)));
  const link: ClaimLink = { secret, code, amount: amount.toString(), hash, at: Date.now() };
  saveLink(s.address, link);
  return { url: linkUrl(link), hash, link, address: l.address };
}

/** Claims a link to a public Stellar address (a withdrawal through the relay: the amount and that address are public). */
export async function claimToAddress(l: LinkSession, to: string): Promise<{ hash: string; amount: bigint }> {
  if (!/^G[A-Z2-7]{55}$/.test(to)) throw new Error("Enter a Stellar address (G…)");
  const st = await linkState(l);
  if (st.claimable <= 0n) throw new Error(st.claimed ? "This link has already been claimed" : "Nothing to claim yet");
  const hash = hashOf(await timed("Claim link withdrawal: the link's keys own this note, it wasn't spent before, and it pays only the address you chose", "policy_tx_2_2_B", () => l.pool.withdraw(st.claimable, to)));
  return { hash, amount: st.claimable };
}

/** Claims a link into the claimer's own pool balance: a private send through the relay, so neither address is in the transaction. */
export async function claimIntoPool(l: LinkSession, s: PoolSession): Promise<{ hash: string; amount: bigint }> {
  const st = await linkState(l);
  if (st.claimable <= 0n) throw new Error(st.claimed ? "This link has already been claimed" : "Nothing to claim yet");
  const k = await s.own.privacyKeys();
  const hash = hashOf(await timed("Claim link into your pool: the link's keys own this note, and it goes to your keys privately", "policy_tx_2_2_B", () => l.pool.transferToKeys(String(k.notePublicKey), String(k.encryptionPublicKey), st.claimable)));
  return { hash, amount: st.claimable };
}

/* ------------------------------------------------------------------ */
/* Pool receipts: prove one note you hold to one person.               */
/* ------------------------------------------------------------------ */

/**
 * Stellar Private Payments' selective disclosure: a Groth16 proof that you own
 * a chosen unspent note in the pool, with its amount, bound to a context (who
 * it is for, why, and a nonce). The person checking makes a request code (their
 * name and a fresh nonce); the receipt only passes for that exact request.
 * Checks, as the protocol defines them: the proof verifies against the
 * canonical disclosure key (pinned here, never taken from the receipt), the
 * context re-derives to what the proof committed to, the root is in the pool's
 * on-chain history, and whether the note has been spent since.
 */
export const DISCLOSURE_VK: Record<string, string> = {
  // Canonical verifying-key hashes published by Stellar Private Payments (docs/src/disclosure.md).
  selectiveDisclosure_1: "0x2a42364021aec5cf50ad9e4208ab46e030e291265034858db1b1b5722595a3f6",
};
export const POOL_REQ_PREFIX = "hf-poolreq:";
export const POOL_RECEIPT_PREFIX = "hf-poolproof:";

export interface PoolRequest {
  /** Who the receipt is for, as the checker wrote it. */
  label: string;
  /** Fresh random nonce, 0x hex. */
  nonce: string;
  purpose: string;
}

const hex = (u: Uint8Array) => "0x" + Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");

export function newPoolRequest(label: string, purpose = "proof of a pool payment"): PoolRequest {
  const l = label.trim().slice(0, 64);
  if (!l) throw new Error("Write who the receipt is for (your name or company)");
  const n = crypto.getRandomValues(new Uint8Array(32));
  n[0] = 0; // keeps the nonce below the BN254 field prime: 248 random bits
  return { label: l, nonce: hex(n), purpose };
}

export const encodePoolRequest = (r: PoolRequest) => POOL_REQ_PREFIX + b64u(unescape(encodeURIComponent(JSON.stringify({ v: 1, ...r }))));

export function decodePoolRequest(text: string): PoolRequest {
  const t = text.trim();
  const at = t.indexOf(POOL_REQ_PREFIX);
  try {
    if (at < 0) throw 0;
    const j = JSON.parse(decodeURIComponent(escape(unb64u(t.slice(at + POOL_REQ_PREFIX.length))))) as { v?: number } & PoolRequest;
    if (j.v !== 1 || !j.label || !/^0x[0-9a-f]{64}$/.test(j.nonce) || !j.purpose) throw 0;
    return { label: j.label, nonce: j.nonce, purpose: j.purpose };
  } catch {
    throw new Error("That isn't a whole pool request code: ask them for it again");
  }
}

/** Makes a receipt for one unspent note, answering the checker's request. */
export async function proveNote(s: PoolSession, code: string, noteId: string, req: PoolRequest): Promise<string> {
  const m = await sdk();
  const p = await pools(s, code);
  const identity = hex(new TextEncoder().encode(req.label));
  const receipt: any = await timed("Pool receipt: you own this unspent note and its amount, for this request only", "selectiveDisclosure_1", () =>
    p.own.disclose(new m.DisclosureRequest([noteId], req.label, identity, req.purpose, req.nonce)),
  );
  if (receipt == null) throw new Error("The pool asked for this account to register first: register your pool keys, then try again");
  return POOL_RECEIPT_PREFIX + b64u(JSON.stringify(receipt.toJSON()));
}

export interface PoolReceiptCheck {
  ok: boolean;
  proof: boolean;
  context: boolean;
  root: boolean;
  unspent: boolean;
  forYou: boolean;
  code: string;
  amount: bigint;
  label: string;
  purpose: string;
  issuedAt: string;
}

/** Checks a pool receipt against the checker's own request. Needs no wallet and no pool session. */
export async function checkPoolReceipt(text: string, req: PoolRequest): Promise<PoolReceiptCheck> {
  const t = text.trim();
  const at = t.indexOf(POOL_RECEIPT_PREFIX);
  let json: string;
  let r: any;
  try {
    if (at < 0) throw 0;
    json = unb64u(t.slice(at + POOL_RECEIPT_PREFIX.length));
    r = JSON.parse(json);
  } catch {
    throw new Error("That isn't a whole pool receipt: ask them to copy it again");
  }
  const vk = DISCLOSURE_VK[r?.circuit?.name];
  if (!vk) throw new Error("This receipt uses a disclosure circuit Hushfold doesn't check");
  const pool = POOL_ASSETS.find((a) => a.pool === r?.context?.poolAddress);
  if (!pool) throw new Error("This receipt is for a pool that isn't Hushfold's");
  const m = await sdk();
  const circuitLock = await (await fetch(`${BASE}dist/circuits/circuits.json`)).json();
  const report = await m.verifySelectiveDisclosure(POOLS.rpcUrl, json, vk, {
    contractConfig: POOLS,
    circuitsBaseUrl: new URL(`${BASE}dist/circuits/`, location.href).href,
    circuitLock,
  });
  const identity = hex(new TextEncoder().encode(req.label));
  const c = r.context ?? {};
  const forYou = c.authorityLabel === req.label && String(c.authorityIdentityPayloadHex).toLowerCase() === identity && String(c.contextNonce).toLowerCase() === req.nonce && c.purpose === req.purpose && c.network === POOLS.network;
  const res = {
    proof: Boolean(report.proofVerified),
    context: Boolean(report.contextVerified),
    root: Boolean(report.knownRootStatus),
    unspent: Boolean(report.nullifiersUnspent),
  };
  return { ...res, forYou, ok: res.proof && res.context && res.root && forYou, code: pool.code, amount: BigInt(r.publicInputs?.amounts?.[0] ?? 0), label: String(c.authorityLabel ?? ""), purpose: String(c.purpose ?? ""), issuedAt: String(r.issuedAt ?? "") };
}

/* ------------------------------------------------------------------ */
/* Donations: give to a creator through the pool.                       */
/* ------------------------------------------------------------------ */

export interface DonationPage {
  to: string;
  code: "XLM" | "USDC";
  name: string;
  message: string;
  amounts: string[];
}

/** The donation page link: everything is in the query, nothing is stored on a server. */
export function donationUrl(d: DonationPage): string {
  const q = new URLSearchParams({ to: d.to, asset: d.code, name: d.name.slice(0, 60), msg: d.message.slice(0, 200), amounts: d.amounts.join(",") });
  return `${location.origin}/donate?${q.toString()}`;
}

export function readDonationPage(search: string): DonationPage {
  const q = new URLSearchParams(search);
  const to = q.get("to") ?? "";
  const code = (q.get("asset") ?? "XLM").toUpperCase();
  if (!/^G[A-Z2-7]{55}$/.test(to)) throw new Error("This donation link has no valid Stellar address");
  if (!poolAsset(code)) throw new Error(`Hushfold has no private pool for ${code}`);
  const amounts = (q.get("amounts") ?? "1,5,20").split(",").map((a) => a.trim()).filter((a) => /^\d+(\.\d{1,7})?$/.test(a)).slice(0, 4);
  return { to, code: code as "XLM" | "USDC", name: (q.get("name") ?? "").slice(0, 60), message: (q.get("msg") ?? "").slice(0, 200), amounts };
}

/**
 * Donates `amount` to `to` through the pool. If the donor's pool balance can't
 * cover it, the shortfall plus the pool fee is moved in first: that deposit is
 * public (the donor and the amount), but the donation itself is a private send
 * through the relay, so the chain doesn't show who received it.
 */
export async function donate(s: PoolSession, code: "XLM" | "USDC", to: string, amount: bigint, log: (m: string) => void = () => {}): Promise<{ hash: string; deposit?: string }> {
  if (!(await canReceive(s, to))) throw new Error("This creator hasn't registered pool keys yet, so a private donation can't reach them");
  let view = await poolView(s, code);
  const need = amount + view.fee;
  let depositHash: string | undefined;
  if (view.balance < need) {
    const top = need - view.balance;
    log(`Moving ${Number(top) / 1e7} ${code} into the pool (public: your account and this amount)…`);
    depositHash = await deposit(s, code, top);
    for (let i = 0; i < 30 && view.balance < need; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      view = await poolView(s, code);
    }
    if (view.balance < need) throw new Error("The deposit landed but isn't spendable yet. Open the Pool page in a minute and send from there.");
  }
  log("Donating privately… the proof is made in your browser.");
  return { hash: await send(s, code, to, amount), deposit: depositHash };
}

/* ------------------------------------------------------------------ */
/* Proof of funds: Hushfold's own circuit and on-chain verifier.        */
/* ------------------------------------------------------------------ */

/**
 * Prove you hold at least an amount in the pool, without revealing how much,
 * which notes, or your address. The checker makes a request (their name, the
 * minimum and a fresh nonce). The prover's browser builds the witness from its
 * notes (the SDK's `noteWitness`, Hushfold's addition), proves it with
 * Hushfold's own Circom circuit (`circuits/hushfoldFunds.circom`, Groth16 on
 * BN254, Hushfold's own trusted setup), and Hushfold's relay submits it to the
 * proof-of-funds contract, which verifies it on chain, asks the pool that the
 * root is known and the notes unspent, and records an attestation under the
 * request's context hash. The checker reads that attestation from the chain.
 */
export const FUNDS_CONTRACT: string = FUNDS.contract;
export const FUNDS_REQ_PREFIX = "hf-fundsreq:";
const FR = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

export interface FundsRequest {
  label: string;
  nonce: string;
  code: "XLM" | "USDC";
  /** Minimum, in base units. */
  min: string;
}

export function newFundsRequest(label: string, code: "XLM" | "USDC", min: bigint): FundsRequest {
  const l = label.trim().slice(0, 64);
  if (!l) throw new Error("Write who the proof is for (your name or company)");
  if (min <= 0n) throw new Error("Ask for an amount above zero");
  return { label: l, nonce: hex(crypto.getRandomValues(new Uint8Array(16))), code, min: min.toString() };
}

export const encodeFundsRequest = (r: FundsRequest) => FUNDS_REQ_PREFIX + b64u(unescape(encodeURIComponent(JSON.stringify({ v: 1, ...r }))));

export function decodeFundsRequest(text: string): FundsRequest {
  const t = text.trim();
  const at = t.indexOf(FUNDS_REQ_PREFIX);
  try {
    if (at < 0) throw 0;
    const j = JSON.parse(decodeURIComponent(escape(unb64u(t.slice(at + FUNDS_REQ_PREFIX.length))))) as { v?: number } & FundsRequest;
    if (j.v !== 1 || !j.label || !/^0x[0-9a-f]{32}$/.test(j.nonce) || !poolAsset(j.code) || !/^\d{1,19}$/.test(j.min)) throw 0;
    return { label: j.label, nonce: j.nonce, code: j.code, min: j.min };
  } catch {
    throw new Error("That isn't a whole proof-of-funds request: ask them for it again");
  }
}

/** The request's context hash: SHA-256 over everything that identifies it, reduced into the BN254 field. */
export async function fundsContext(r: FundsRequest): Promise<bigint> {
  const pool = poolAsset(r.code)!.pool;
  const msg = `hushfold-funds-v1|${POOLS.network}|${FUNDS_CONTRACT}|${pool}|${r.label}|${r.nonce}|${r.min}`;
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(msg)));
  return BigInt(hex(d)) % FR;
}

const be32 = (x: bigint | string) => BigInt(x).toString(16).padStart(64, "0");
const hexBytes = (h: string) => Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)));

/** Proves the request with the account's notes and has the relay record it on chain. */
export async function proveFunds(s: PoolSession, req: FundsRequest, log: (m: string) => void = () => {}): Promise<{ hash: string; ms: number }> {
  const min = BigInt(req.min);
  const view = await poolView(s, req.code);
  const notes = view.notes.filter((n) => !n.spent && !n.pending && n.amount > 0n).sort((a, b) => (b.amount > a.amount ? 1 : -1));
  let chosen = notes.slice(0, 1);
  if (!chosen[0] || chosen[0].amount < min) chosen = notes.slice(0, 2);
  const total = chosen.reduce((t, n) => t + n.amount, 0n);
  if (total < min) throw new Error(`Your ${req.code} notes can't cover that: Hushfold's circuit adds up to your two largest notes. Move more in, or combine notes by sending to yourself.`);
  const p = await pools(s, req.code);
  log("Building the witness from your notes, in this browser…");
  const w = JSON.parse(await p.own.noteWitness(chosen.map((n) => n.id))) as Record<string, string[] | string>;
  const arr = (k: string) => (Array.isArray(w[k]) ? (w[k] as string[]) : [w[k] as string]);
  const els = arr("inPathElements");
  const levels = els.length / chosen.length;
  const slot = (i: number) =>
    i < chosen.length
      ? { a: arr("inAmount")[i]!, k: arr("inPrivateKey")[i]!, b: arr("inBlinding")[i]!, p: arr("inPathIndices")[i]!, e: els.slice(i * levels, (i + 1) * levels), n: arr("expectedNullifier")[i]! }
      : { a: "0", k: "0", b: "0", p: "0", e: Array(levels).fill("0"), n: "0" };
  const [x, y] = [slot(0), slot(1)];
  const context = await fundsContext(req);
  const input = {
    root: BigInt(arr("roots")[0]!).toString(),
    nullifier: [BigInt(x.n).toString(), BigInt(y.n).toString()],
    threshold: min.toString(),
    contextHash: context.toString(),
    inAmount: [x.a, y.a].map((v) => BigInt(v).toString()),
    inPrivateKey: [x.k, y.k].map((v) => BigInt(v).toString()),
    inBlinding: [x.b, y.b].map((v) => BigInt(v).toString()),
    inPathIndices: [x.p, y.p].map((v) => BigInt(v).toString()),
    inPathElements: [x.e, y.e].map((r) => r.map((v) => BigInt(v).toString())),
  };
  log("Proving with Hushfold's circuit (Groth16), in this browser…");
  const snark = (await import("snarkjs")) as any;
  const t0 = performance.now();
  const { proof, publicSignals } = await snark.groth16.fullProve(input, "/zk/hushfoldFunds.wasm", "/zk/hushfoldFunds.zkey");
  const ms = performance.now() - t0;
  const vk = await (await fetch("/zk/verification_key.json")).json();
  if (!(await snark.groth16.verify(vk, publicSignals, proof))) throw new Error("The proof failed its check in this browser, so it wasn't sent");
  window.dispatchEvent(new CustomEvent(POOL_PROOF_EVENT, { detail: { what: `Proof of funds: at least ${Number(min) / 1e7} ${req.code}, for ${req.label} only. Hushfold's own circuit`, circuit: "hushfoldFunds", provingMs: ms, totalMs: ms, at: Date.now() } }));

  log("Hushfold's relay is submitting it; the contract verifies it on chain…");
  const sdkS = await import("@stellar/stellar-sdk");
  const { rpc, Contract, TransactionBuilder, nativeToScVal, xdr } = sdkS;
  const server = new rpc.Server(POOLS.rpcUrl);
  const u256 = (v: string | bigint) => nativeToScVal(BigInt(v), { type: "u256" });
  const bytesVal = (h: string) => xdr.ScVal.scvBytes(Buffer.from(hexBytes(h)));
  const proofVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("a"), val: bytesVal(be32(proof.pi_a[0]) + be32(proof.pi_a[1])) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("b"), val: bytesVal(be32(proof.pi_b[0][1]) + be32(proof.pi_b[0][0]) + be32(proof.pi_b[1][1]) + be32(proof.pi_b[1][0])) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("c"), val: bytesVal(be32(proof.pi_c[0]) + be32(proof.pi_c[1])) }),
  ]);
  const op = new Contract(FUNDS_CONTRACT).call(
    "attest",
    nativeToScVal(sdkS.Address.fromString(poolAsset(req.code)!.pool), { type: "address" }),
    proofVal,
    u256(publicSignals[0]),
    xdr.ScVal.scvVec([u256(publicSignals[1]), u256(publicSignals[2])]),
    nativeToScVal(BigInt(publicSignals[3]), { type: "u64" }),
    u256(publicSignals[4]),
  );
  const source = await server.getAccount(s.relay);
  let tx = new TransactionBuilder(source, { fee: "1000000", networkPassphrase: POOLS.networkPassphrase }).addOperation(op).setTimeout(120).build();
  try {
    tx = await server.prepareTransaction(tx);
  } catch (e) {
    const code = String((e as Error).message).match(/Error\(Contract, #(\d+)\)/)?.[1];
    const why: Record<string, string> = {
      "1": "the contract doesn't accept proofs for this pool",
      "2": "the pool moved on since the proof was made: try again",
      "3": "one of the notes has been spent",
      "4": "the contract refused the proof",
      "5": "this request has already been proved: ask them for a new one",
      "6": "the proof's inputs are malformed",
    };
    throw new Error(code && why[code] ? `Not recorded: ${why[code]}` : `The proof couldn't be submitted: ${(e as Error).message}`);
  }
  const r = await fetch(`${POOL_SERVICE_URL}/pool/relay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ xdr: tx.toXDR() }) });
  const j = (await r.json()) as { xdr?: string; error?: string };
  if (!r.ok || !j.xdr) throw new Error(`The relay refused: ${j.error ?? r.status}`);
  const signed = TransactionBuilder.fromXDR(j.xdr, POOLS.networkPassphrase);
  const sent = await server.sendTransaction(signed);
  if (sent.status === "ERROR") throw new Error("The network refused the proof-of-funds transaction");
  for (let i = 0; i < 30; i++) {
    const g = await server.getTransaction(sent.hash);
    if (g.status === "SUCCESS") return { hash: sent.hash, ms };
    if (g.status === "FAILED") throw new Error(`The contract refused the proof (${sent.hash})`);
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error(`The proof-of-funds transaction didn't confirm in time (${sent.hash})`);
}

export interface FundsAttestation {
  threshold: bigint;
  ledger: number;
  timestamp: number;
  stillUnspent: boolean;
  pool: string;
}

/** Reads the attestation for a request straight from the contract. No wallet needed. */
export async function readFunds(req: FundsRequest): Promise<FundsAttestation | null> {
  const sdkS = await import("@stellar/stellar-sdk");
  const { rpc, Contract, TransactionBuilder, nativeToScVal, scValToNative, Account, Keypair } = sdkS;
  const server = new rpc.Server(POOLS.rpcUrl);
  const ctx = nativeToScVal(await fundsContext(req), { type: "u256" });
  const read = async (fn: string) => {
    const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), { fee: "100", networkPassphrase: POOLS.networkPassphrase }).addOperation(new Contract(FUNDS_CONTRACT).call(fn, ctx)).setTimeout(60).build();
    const sim = await server.simulateTransaction(tx);
    if (!("result" in sim) || !sim.result) throw new Error("Couldn't read the proof-of-funds contract");
    return scValToNative(sim.result.retval);
  };
  const att = (await read("get")) as { threshold: bigint; ledger: number; timestamp: bigint; pool: string } | undefined;
  if (!att) return null;
  return { threshold: BigInt(att.threshold), ledger: Number(att.ledger), timestamp: Number(att.timestamp), pool: String(att.pool), stillUnspent: Boolean(await read("still_unspent")) };
}
