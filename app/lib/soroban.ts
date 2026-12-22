/** Minimal Soroban contract calls: simulate-to-read and sign-and-send. */
import { Address, Contract, Horizon, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import type { Signer } from "stellar-confidential-token-sdk";
import { DEPLOYMENT } from "./config";

export const server = new rpc.Server(DEPLOYMENT.rpcUrl);
export const horizon = new Horizon.Server(DEPLOYMENT.horizonUrl);

export const addr = (a: string) => new Address(a).toScVal();
export const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });
export const bytes32 = (hex: string) => nativeToScVal(Buffer.from(hex, "hex"));

/** Reads a view function by simulating it from `source`. */
export async function read<T>(contract: string, fn: string, args: xdr.ScVal[], source: string): Promise<T> {
  const account = await server.getAccount(source);
  const tx = new TransactionBuilder(account, { fee: "100", networkPassphrase: DEPLOYMENT.networkPassphrase })
    .addOperation(new Contract(contract).call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result!.retval) as T;
}

export interface Sent {
  hash: string;
  result: unknown;
  feeCharged: bigint;
}

/** Simulates, signs with `signer`, sends and waits for `fn` on `contract`. */
export async function invoke(signer: Signer, contract: string, fn: string, args: xdr.ScVal[]): Promise<Sent> {
  const account = await server.getAccount(signer.publicKey);
  const built = new TransactionBuilder(account, { fee: "1000", networkPassphrase: DEPLOYMENT.networkPassphrase })
    .addOperation(new Contract(contract).call(fn, ...args))
    .setTimeout(120)
    .build();
  const prepared = await server.prepareTransaction(built);
  const signed = TransactionBuilder.fromXDR(await signer.sign(prepared.toXDR()), DEPLOYMENT.networkPassphrase);
  const sent = await server.sendTransaction(signed);
  if (sent.status === "ERROR") throw new Error(`transaction rejected: ${sent.errorResult?.result().switch().name ?? "error"}`);
  for (let i = 0; i < 60; i++) {
    const r = await server.getTransaction(sent.hash);
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const fee = r.resultXdr.feeCharged();
      return { hash: sent.hash, result: r.returnValue ? scValToNative(r.returnValue) : undefined, feeCharged: BigInt(fee.toString()) };
    }
    if (r.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`transaction failed (${sent.hash})`);
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error(`timed out waiting for ${sent.hash}`);
}

/** Public balances from Horizon: XLM and Circle USDC (null if no trustline). */
export async function publicBalances(account: string): Promise<{ xlm: string; usdc: string | null } | null> {
  try {
    const a = await horizon.loadAccount(account);
    let xlm = "0";
    let usdc: string | null = null;
    for (const b of a.balances) {
      if (b.asset_type === "native") xlm = b.balance;
      else if ("asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === DEPLOYMENT.usdcIssuer) usdc = b.balance;
    }
    return { xlm, usdc };
  } catch {
    return null;
  }
}
