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
  cctp: { forwarder: string; transmitter: string; stellarDomain: number };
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

// ------------------------------------------------- shared run helpers ---

import { Contract, TransactionBuilder, rpc, type xdr } from "@stellar/stellar-sdk";
import { CircuitProver, buildRegisterWitness, submitRegister } from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";

export function rpcServer(d: Deployment): rpc.Server {
  return new rpc.Server(d.rpcUrl);
}

/** Registers `kp` with the asset's confidential token if it is not yet. */
export async function ensureRegistered(d: Deployment, a: Asset, kp: Keypair, auditorId = d.defaultAuditorId): Promise<string | null> {
  const client = chainClient(d, a);
  if (await client.confidentialBalance(kp.publicKey())) return null;
  const w = buildRegisterWitness(confidentialKeys(kp, a.ctoken), kp.publicKey());
  const prover = new CircuitProver(loadCircuit("register"));
  const { proof } = await prover.prove(w.inputs);
  await prover.destroy();
  return (await submitRegister(client, signerFor(kp, d), kp.publicKey(), auditorId, w, proof)).hash;
}

export interface Sent {
  hash: string;
  ok: boolean;
  feeCharged: bigint;
  error?: string;
}

/**
 * Builds, simulates, signs with `signer` only and submits one contract call.
 * Never throws for an on-chain refusal: returns ok=false with the reason, so
 * attack runs can count refusals.
 */
export async function call(d: Deployment, signer: Keypair, contract: string, fn: string, args: xdr.ScVal[]): Promise<Sent> {
  const server = rpcServer(d);
  try {
    const account = await server.getAccount(signer.publicKey());
    const tx = new TransactionBuilder(account, { fee: "1000", networkPassphrase: d.networkPassphrase })
      .addOperation(new Contract(contract).call(fn, ...args))
      .setTimeout(120)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) return { hash: "", ok: false, feeCharged: 0n, error: firstLine(sim.error) };
    const prepared = rpc.assembleTransaction(tx, sim).build();
    prepared.sign(signer);
    const sent = await server.sendTransaction(prepared);
    if (sent.status === "ERROR") return { hash: sent.hash, ok: false, feeCharged: 0n, error: sent.errorResult?.result().switch().name ?? "rejected" };
    for (let i = 0; i < 60; i++) {
      const r = await server.getTransaction(sent.hash);
      if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return { hash: sent.hash, ok: true, feeCharged: BigInt(r.resultXdr.feeCharged().toString()) };
      }
      if (r.status === rpc.Api.GetTransactionStatus.FAILED) {
        return { hash: sent.hash, ok: false, feeCharged: BigInt(r.resultXdr.feeCharged().toString()), error: "failed on chain" };
      }
      await new Promise((res) => setTimeout(res, 1500));
    }
    return { hash: sent.hash, ok: false, feeCharged: 0n, error: "timed out" };
  } catch (e) {
    return { hash: "", ok: false, feeCharged: 0n, error: firstLine(e instanceof Error ? e.message : String(e)) };
  }
}

function firstLine(s: string): string {
  const m = s.match(/Error\((Contract|Auth|Value|Storage|Context|Budget|Crypto|Object|WasmVm), [^)]*\)/);
  return m ? m[0] : s.split("\n")[0]!.slice(0, 160);
}

/** Everything the network stores about a transaction, as raw bytes and JSON text. */
export async function rawTransaction(d: Deployment, hash: string): Promise<{ bytes: Buffer; text: string; ledger: number; feeCharged: bigint } | null> {
  const r = await fetch(d.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash } }),
  });
  const res = (await r.json()) as { result?: Record<string, unknown> };
  const t = res.result;
  if (!t || t.status !== "SUCCESS") return null;
  const parts = Object.entries(t)
    .filter(([k, v]) => k.endsWith("Xdr") && typeof v === "string")
    .map(([, v]) => Buffer.from(v as string, "base64"));
  const result = xdrResultFee(t.resultXdr as string);
  // The same transaction decoded to JSON by the RPC, so numbers appear as text.
  const j = await fetch(d.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash, xdrFormat: "json" } }),
  });
  const decoded = JSON.stringify(((await j.json()) as { result?: unknown }).result ?? {});
  return { bytes: Buffer.concat(parts), text: decoded, ledger: Number(t.ledger), feeCharged: result };
}

function xdrResultFee(b64: string): bigint {
  // TransactionResult starts with int64 feeCharged.
  return Buffer.from(b64, "base64").readBigInt64BE(0);
}

/**
 * Searches a transaction's stored data for an amount in every encoding a
 * leak could take: 7-decimal units as i128/i64/u64 (big and little endian),
 * and the decimal text of both units and whole tokens.
 */
export function findAmount(raw: { bytes: Buffer; text: string }, units: bigint, decimals = 7): string[] {
  const hits: string[] = [];
  const be = (n: bigint, len: number) => {
    const b = Buffer.alloc(len);
    let v = n;
    for (let i = len - 1; i >= 0; i--) {
      b[i] = Number(v & 0xffn);
      v >>= 8n;
    }
    return b;
  };
  const encodings: [string, Buffer][] = [
    ["i128 big-endian", be(units, 16)],
    ["64-bit big-endian", be(units, 8)],
    ["64-bit little-endian", Buffer.from(be(units, 8)).reverse()],
  ];
  for (const [name, enc] of encodings) if (raw.bytes.includes(enc)) hits.push(name);
  // Whole-number matches only, in the decoded JSON.
  const whole = amount(units);
  for (const s of [units.toString(), whole]) {
    const re = new RegExp(`(^|[^0-9.])${s.replace(".", "\\.")}([^0-9]|$)`);
    if (re.test(raw.text)) hits.push(`decoded text ${s}`);
  }
  void decimals;
  return hits;
}
