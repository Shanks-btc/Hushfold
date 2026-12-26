/**
 * Pool relay: submits private-pool spends for users, so the user's address is
 * not in the transaction. A pool `transact` needs a signature only from its
 * `sender`, whose tokens it pulls only for a deposit; the zero-knowledge proof
 * authorizes the spend and binds the recipient and amount (ext data hash). So
 * the relay can be the sender of a private transfer or a withdrawal, and pays
 * its network fee, without being able to change where the money goes.
 *
 * What it signs, and nothing else (checked before signing):
 * - a plain transaction (not a fee bump) whose source is the relay, one operation
 * - the operation calls `transact` on one of Hushfold's private pools
 * - the call's `sender` is the relay, and its external amount is zero or
 *   negative: a transfer or a withdrawal, never a deposit (which would pull the
 *   relay's own tokens)
 * - no authorization entry for any address (the relay acts as source account)
 * - a capped fee, and per-network-address and per-hour limits
 * It signs and returns; the user's browser submits.
 */
import { Address, Keypair, Transaction, TransactionBuilder, scValToNative, xdr } from "@stellar/stellar-sdk";
import POOLS from "@/lib/pool-deployment.json";
import { HttpError } from "./pool";
import { getStore } from "./store";
import { MAX_XDR_CHARS } from "./sponsor";

export const RELAY_MAX_FEE = 20_000_000; // 2 XLM; a private transfer costs about 0.4
export const RELAY_PER_IP_PER_DAY = 40;
export const RELAY_PER_HOUR = 300;
const POOL_IDS = new Set(POOLS.pools.filter((p) => p.enabled).map((p) => p.poolContractId));

function relayKey(): Keypair {
  const s = process.env.POOL_RELAY_SECRET ?? process.env.SPONSOR_SECRET;
  if (!s) throw new HttpError(503, "pool relay not configured: set POOL_RELAY_SECRET");
  return Keypair.fromSecret(s);
}
export function relayAddress(): string | null {
  const s = process.env.POOL_RELAY_SECRET ?? process.env.SPONSOR_SECRET;
  return s ? Keypair.fromSecret(s).publicKey() : null;
}

/** Refuses anything but a pool transfer or withdrawal with the relay as sender. Returns the pool and the external amount. */
export function checkRelayed(tx: Transaction, relay: string): { pool: string; extAmount: bigint } {
  if (tx.source !== relay) throw new HttpError(400, "the relay must be the transaction source");
  if (tx.operations.length !== 1) throw new HttpError(400, "exactly one operation is relayed");
  if (Number(tx.fee) > RELAY_MAX_FEE) throw new HttpError(400, `fee ${tx.fee} is over the relay's limit of ${RELAY_MAX_FEE} stroops`);
  const op = tx.operations[0]!;
  if (op.type !== "invokeHostFunction") throw new HttpError(400, "only private-pool calls are relayed");
  if (op.source && op.source !== relay) throw new HttpError(400, "the operation must act for the relay");
  if (op.func.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract()) throw new HttpError(400, "only contract calls are relayed");
  const call = op.func.invokeContract();
  const pool = Address.fromScAddress(call.contractAddress()).toString();
  if (!POOL_IDS.has(pool)) throw new HttpError(400, `contract ${pool} is not a Hushfold private pool`);
  if (call.functionName().toString() !== "transact") throw new HttpError(400, "only transact is relayed");
  const args = call.args();
  if (args.length !== 3) throw new HttpError(400, "transact takes three arguments");
  const sender = Address.fromScVal(args[2]!).toString();
  if (sender !== relay) throw new HttpError(400, "the relay must be the sender: deposits are made from your own account");
  const ext = scValToNative(args[1]!) as { ext_amount?: bigint };
  const extAmount = BigInt(ext.ext_amount ?? 0n);
  if (extAmount > 0n) throw new HttpError(400, "a deposit pulls the sender's tokens: the relay doesn't make deposits");
  if ((op.auth ?? []).some((a) => a.credentials().switch() === xdr.SorobanCredentialsType.sorobanCredentialsAddress())) {
    throw new HttpError(400, "the relayed call may not ask any address for authorization");
  }
  return { pool, extAmount };
}

export async function relay(input: { xdr?: unknown }, ip: string): Promise<{ xdr: string; relay: string; pool: string; kind: "transfer" | "withdrawal" }> {
  if (typeof input.xdr !== "string" || input.xdr.length > MAX_XDR_CHARS) throw new HttpError(400, "send { xdr: the transaction to relay }");
  const key = relayKey();
  let tx: Transaction;
  try {
    const t = TransactionBuilder.fromXDR(input.xdr, POOLS.networkPassphrase);
    if (!(t instanceof Transaction)) throw new Error("fee bump");
    tx = t;
  } catch {
    throw new HttpError(400, "not a transaction this relay can read");
  }
  const { pool, extAmount } = checkRelayed(tx, key.publicKey());
  const store = getStore();
  const day = new Date().toISOString().slice(0, 10);
  const hour = new Date().toISOString().slice(0, 13);
  if ((await store.incr(`rl:relay:${ip}:${day}`, 86_400)) > RELAY_PER_IP_PER_DAY) throw new HttpError(429, "this network used its relayed transactions for today");
  if ((await store.incr(`rl:relay:all:${hour}`, 3600)) > RELAY_PER_HOUR) throw new HttpError(429, "the relay is busy, try again in an hour");
  tx.sign(key);
  return { xdr: tx.toXDR(), relay: key.publicKey(), pool, kind: extAmount < 0n ? "withdrawal" : "transfer" };
}
