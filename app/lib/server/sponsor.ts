/**
 * Fee sponsor: Hushfold pays the network fee, so a user needs no XLM.
 *
 * The user signs their own transaction as usual. This service wraps it in a
 * fee-bump transaction signed by the sponsor account, which pays the fee and
 * nothing else: a fee-bump signature cannot change or authorize anything inside
 * the inner transaction.
 *
 * What it pays for, and nothing else (checked before signing):
 * - an inner transaction (not a fee bump) with one operation, signed by its source
 * - the operation is a contract call to a Hushfold confidential token
 *   (register, deposit, merge, confidential_transfer, withdraw) or a Hushfold
 *   inbox (pay, pay_invoice, claim, withdraw_pending)
 * - the sponsor is not the source of the transaction or of the operation
 * - the fee the inner transaction asks for is at most MAX_INNER_FEE
 * - limits: per account per day and for the whole service per hour
 *
 * It can also open a new account whose base reserve the sponsor pays
 * (sponsored reserves), so a user can start with 0 XLM.
 */
import { Address, Keypair, Operation, StrKey, Transaction, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { DEPLOYMENT as d } from "@/lib/config";
import { HttpError } from "./pool";
import { getStore } from "./store";

/** Most an inner transaction may ask for: 0.2 XLM. A private send costs about 0.03. */
export const MAX_INNER_FEE = 2_000_000;
/** Stellar's largest transaction (132,096 bytes) as base64. A register transaction is about 41,000. */
export const MAX_XDR_CHARS = 176_200;
export const PER_ACCOUNT_PER_DAY = 40;
export const PER_HOUR = 600;
export const NEW_ACCOUNTS_PER_HOUR = 30;

const TOKEN_FNS = new Set(["register", "deposit", "merge", "confidential_transfer", "withdraw"]);
const INBOX_FNS = new Set(["pay", "pay_invoice", "claim", "withdraw_pending"]);

function sponsorKey(): Keypair {
  const s = process.env.SPONSOR_SECRET;
  if (!s) throw new HttpError(503, "fee sponsor not configured: set SPONSOR_SECRET");
  return Keypair.fromSecret(s);
}

export function sponsorAddress(): string | null {
  const s = process.env.SPONSOR_SECRET;
  return s ? Keypair.fromSecret(s).publicKey() : null;
}

/** Which Hushfold contract and function this operation calls, or why it is refused. */
export function checkInner(inner: Transaction, sponsor: string): { contract: string; fn: string } {
  if (inner.source === sponsor) throw new HttpError(400, "the sponsor cannot be the transaction source");
  if (inner.operations.length !== 1) throw new HttpError(400, "exactly one operation is sponsored");
  if (inner.signatures.length < 1) throw new HttpError(400, "sign the transaction before asking for a sponsor");
  if (Number(inner.fee) > MAX_INNER_FEE) throw new HttpError(400, `fee ${inner.fee} is over the sponsored limit of ${MAX_INNER_FEE} stroops`);
  const op = inner.operations[0]!;
  if (op.type !== "invokeHostFunction") throw new HttpError(400, "only Hushfold contract calls are sponsored");
  if (op.source && op.source !== inner.source) throw new HttpError(400, "the operation must act for the transaction source");
  const func = op.func;
  if (func.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract()) throw new HttpError(400, "only contract calls are sponsored");
  const call = func.invokeContract();
  const contract = Address.fromScAddress(call.contractAddress()).toString();
  const fn = call.functionName().toString();
  const asset = d.assets.find((a) => a.ctoken === contract || a.inbox === contract);
  if (!asset) throw new HttpError(400, `contract ${contract} is not a Hushfold contract`);
  const allowed = asset.ctoken === contract ? TOKEN_FNS : INBOX_FNS;
  if (!allowed.has(fn)) throw new HttpError(400, `${fn} is not a sponsored function`);
  // Nothing in the call may need the sponsor's own authorization.
  for (const a of op.auth ?? []) {
    const c = a.credentials();
    if (c.switch() === xdr.SorobanCredentialsType.sorobanCredentialsAddress() && Address.fromScAddress(c.address().address()).toString() === sponsor) {
      throw new HttpError(400, "the call asks for the sponsor's authorization");
    }
  }
  return { contract, fn };
}

async function limit(account: string) {
  const store = getStore();
  const day = new Date().toISOString().slice(0, 10);
  const hour = new Date().toISOString().slice(0, 13);
  if ((await store.incr(`rl:sponsor:${account}:${day}`, 86_400)) > PER_ACCOUNT_PER_DAY) throw new HttpError(429, "this account used its sponsored transactions for today");
  if ((await store.incr(`rl:sponsor:all:${hour}`, 3600)) > PER_HOUR) throw new HttpError(429, "the fee sponsor is busy, try again in an hour");
}

/** Wraps a signed inner transaction in a fee bump paid by the sponsor. */
export async function sponsor(input: { xdr?: unknown }): Promise<{ xdr: string; sponsor: string; contract: string; fn: string }> {
  if (typeof input.xdr !== "string" || input.xdr.length > MAX_XDR_CHARS) throw new HttpError(400, "xdr: a signed transaction in base64");
  let inner: Transaction;
  try {
    const parsed = TransactionBuilder.fromXDR(input.xdr, d.networkPassphrase);
    if (!(parsed instanceof Transaction)) throw new Error("fee bump");
    inner = parsed;
  } catch {
    throw new HttpError(400, "xdr is not a signed transaction (fee bumps are not accepted)");
  }
  const kp = sponsorKey();
  const what = checkInner(inner, kp.publicKey());
  await limit(inner.source);
  const bump = TransactionBuilder.buildFeeBumpTransaction(kp, inner.fee, inner, d.networkPassphrase);
  bump.sign(kp);
  return { xdr: bump.toXDR(), sponsor: kp.publicKey(), ...what };
}

/**
 * A transaction that opens `address` with the sponsor paying its base reserve,
 * signed by the sponsor. The new account's owner adds the second signature and
 * submits it; the account starts with 0 XLM.
 */
export async function openAccount(input: { address?: unknown }): Promise<{ xdr: string; sponsor: string }> {
  const address = typeof input.address === "string" ? input.address : "";
  if (!StrKey.isValidEd25519PublicKey(address)) throw new HttpError(400, "address: a G... account");
  const kp = sponsorKey();
  if (address === kp.publicKey()) throw new HttpError(400, "that is the sponsor");
  const server = new rpc.Server(d.rpcUrl);
  try {
    await server.getAccount(address);
    throw new HttpError(409, "this account already exists");
  } catch (e) {
    if (e instanceof HttpError) throw e;
  }
  const hour = new Date().toISOString().slice(0, 13);
  if ((await getStore().incr(`rl:sponsor:accounts:${hour}`, 3600)) > NEW_ACCOUNTS_PER_HOUR) throw new HttpError(429, "too many new accounts this hour, try later");
  const src = await server.getAccount(kp.publicKey());
  const t = new TransactionBuilder(src, { fee: "1000", networkPassphrase: d.networkPassphrase })
    .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: address }))
    .addOperation(Operation.createAccount({ destination: address, startingBalance: "0" }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: address }))
    .setTimeout(120)
    .build();
  t.sign(kp);
  return { xdr: t.toXDR(), sponsor: kp.publicKey() };
}
