/**
 * PrivateWallet: one user's view of Hushfold, in the browser.
 *
 * Confidential keys are derived from a signature by the user's Stellar key
 * (SEP-53 signer root), so the same account gets the same keys on any device.
 * All proofs are generated here with bb.js; the confidential secret never
 * leaves the browser. Structure follows the MIT-licensed OpenZeppelin
 * confidential token demo's ConfidentialWallet, extended with the inbox.
 */
import { Keypair } from "@stellar/stellar-sdk";
import {
  ChainClient,
  LocalStorageStore,
  StateDivergedError,
  StateEngine,
  StateUnverifiedError,
  addressToField,
  buildRegisterWitness,
  buildTransferWitness,
  buildWithdrawWitness,
  DOMAIN,
  decryptWithDomain,
  deriveKeys,
  deriveSk,
  disclosureNonce,
  disclosureOriginator,
  proveRecipientDisclosure,
  proveSenderDisclosure,
  ecdh,
  senderEphemeralScalar,
  fromHex,
  hybridFetchEvents,
  proverFromArtifact,
  sep53Payload,
  skSigningMessage,
  submitDeposit,
  submitMerge,
  submitRegister,
  submitTransfer,
  submitWithdraw,
  toHex32,
  type CircuitProver,
  type ConfidentialEvent,
  type KeyPair,
  type DisclosableEvent,
  type DisclosureBundle,
  type DisclosureRequest,
} from "stellar-confidential-token-sdk";
import { archive } from "@/lib/archive";
import { encodeViewKey } from "@/lib/viewkey";
import discloseRecipientCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_recipient.json";
import discloseSenderCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_sender.json";
import registerCircuit from "stellar-confidential-token-sdk/circuits/register.json";
import transferCircuit from "stellar-confidential-token-sdk/circuits/transfer.json";
import withdrawCircuit from "stellar-confidential-token-sdk/circuits/withdraw.json";
import { ensureBrowserBackend } from "./bb-loader";
import { DEPLOYMENT as D, type Asset } from "./config";
import type { AppSigner } from "./signers";
import { addr, bytes32, i128, invoke, publicBalances, read, type Sent } from "./soroban";

export type Log = (msg: string) => void;

/** Must match operator/src/pool-service.ts. */
export function privatePaymentMessage(invoice: string, txHash: string): string {
  return `Hushfold: my confidential transfer ${txHash} pays invoice ${invoice}`;
}
export type Phase = "proving" | "submitting";

export interface WalletView {
  address: string;
  asset: string;
  kind: AppSigner["kind"];
  registered: boolean;
  auditorId: number | null;
  receiving: bigint;
  spendable: bigint;
  /** What the inbox is holding for this account until it registers. */
  pending: bigint;
  /** This account's public balance of the asset; null: no trustline. */
  publicBalance: string | null;
  /** Public balances of every asset, by code. */
  publicAll: Record<string, string | null>;
  xlm: string;
  health: "ok" | "diverged" | "unverified";
}

export interface Activity {
  kind: "received" | "sent" | "deposit" | "withdraw" | "register" | "merge";
  counterparty?: string;
  /** null: hidden from this wallet (e.g. a transfer it did not take part in). */
  amount: bigint | null;
  ledger: number;
  txHash: string;
}

const CIRCUITS = {
  register: registerCircuit,
  transfer: transferCircuit,
  withdraw: withdrawCircuit,
  disclose_recipient: discloseRecipientCircuit,
  disclose_sender: discloseSenderCircuit,
} as const;
type Circuit = keyof typeof CIRCUITS;

const clients = new Map<string, ChainClient>();
/** SDK client for one asset's confidential token. */
export function clientFor(asset: Asset): ChainClient {
  let c = clients.get(asset.code);
  if (!c) {
    c = new ChainClient({
      rpcUrl: D.rpcUrl,
      networkPassphrase: D.networkPassphrase,
      contracts: { token: asset.ctoken, verifier: D.verifier, auditor: D.auditorRegistry },
    } as never);
    clients.set(asset.code, c);
  }
  return c;
}

/** Derives `sk` from the signer's SEP-53 signature (twice for an external wallet, to catch non-determinism). */
async function deriveSecret(signer: AppSigner, token: string, log: Log): Promise<bigint> {
  const message = skSigningMessage(token, signer.publicKey);
  const payload = sep53Payload(message);
  const pk = Keypair.fromPublicKey(signer.publicKey);
  const rounds = signer.kind === "wallet" ? 2 : 1;
  const sigs: Uint8Array[] = [];
  for (let i = 0; i < rounds; i++) {
    if (signer.kind === "wallet") log(`Approve the key message in ${signer.walletName ?? "your wallet"} (${i + 1} of ${rounds})…`);
    const sig = await signer.signMessage(message);
    if (!pk.verify(Buffer.from(payload), Buffer.from(sig))) {
      throw new Error("The wallet's signature does not match this account, so no key was derived");
    }
    sigs.push(sig);
  }
  if (sigs.length === 2 && !sigs[0]!.every((b, i) => b === sigs[1]![i])) {
    throw new Error("The wallet returned two different signatures for the same message; keys from it could not be recovered later");
  }
  return deriveSk(sigs[0]!, token, signer.publicKey).sk;
}

export class PrivateWallet {
  private provers = new Map<Circuit, CircuitProver>();

  private constructor(
    readonly signer: AppSigner,
    readonly asset: Asset,
    private client: ChainClient,
    private keys: KeyPair,
    private engine: StateEngine,
    private store: LocalStorageStore,
    private log: Log,
  ) {}

  get address(): string {
    return this.signer.publicKey;
  }

  static async connect(signer: AppSigner, asset: Asset, log: Log): Promise<PrivateWallet> {
    ensureBrowserBackend();
    const client = clientFor(asset);
    const addrF = addressToField(asset.ctoken);
    const skKey = `pi:sk:${asset.ctoken}:${signer.publicKey}`;
    const onchain = await client.confidentialBalance(signer.publicKey);
    const fits = (k: KeyPair) => !onchain || onchain.spendingKey.equals(k.Y);
    const cached = localStorage.getItem(skKey);
    let keys = cached ? deriveKeys(fromHex(cached), addrF) : null;
    if (keys && !fits(keys)) {
      localStorage.removeItem(skKey);
      keys = null;
    }
    if (!keys) {
      if (signer.kind === "wallet") log(`Creating your ${asset.code} key: approve in ${signer.walletName ?? "your wallet"}.`);
      keys = deriveKeys(await deriveSecret(signer, asset.ctoken, log), addrF);
      if (!fits(keys)) throw new Error("This account is registered under a different key than this wallet derives");
      localStorage.setItem(skKey, toHex32(keys.sk));
    }
    const store = new LocalStorageStore(`pi:state:${asset.ctoken}:`);
    const engine = new StateEngine({ client, store, keys, address: signer.publicKey, fromLedger: asset.syncFromLedger, indexer: archive });
    return new PrivateWallet(signer, asset, client, keys, engine, store, log);
  }

  private prover(name: Circuit): CircuitProver {
    let p = this.provers.get(name);
    if (!p) {
      // Disclosure proofs are verified off chain in the ZK flavour their pinned
      // keys record; token proofs must not be, or the on-chain verifier rejects.
      p = timed(name, proverFromArtifact(CIRCUITS[name] as never, { zk: name.startsWith("disclose_") }));
      this.provers.set(name, p);
    }
    return p;
  }

  async refresh(): Promise<WalletView> {
    let health: WalletView["health"] = "ok";
    let state;
    try {
      state = await this.engine.sync();
    } catch (e) {
      if (e instanceof StateDivergedError) health = "diverged";
      else if (e instanceof StateUnverifiedError) health = "unverified";
      else throw e;
      state = await this.engine.current();
    }
    const [onchain, pub, pending] = await Promise.all([
      this.client.confidentialBalance(this.address),
      publicBalances(this.address),
      read<bigint>(this.asset.inbox, "pending", [addr(this.address)], this.address).catch(() => 0n),
    ]);
    return {
      address: this.address,
      asset: this.asset.code,
      kind: this.signer.kind,
      registered: onchain !== null,
      auditorId: onchain?.auditorId ?? null,
      receiving: state.receiving.v,
      spendable: state.spendable.v,
      pending: BigInt(pending ?? 0),
      publicBalance: pub?.[this.asset.code] ?? null,
      publicAll: pub ?? {},
      xlm: pub?.XLM ?? "0",
      health,
    };
  }

  /** Registers with the confidential token; payments to this account then land in its confidential balance. */
  async register(auditorId: number, onPhase?: (p: Phase) => void): Promise<string> {
    const w = buildRegisterWitness(this.keys, this.address);
    onPhase?.("proving");
    this.log("Generating the registration proof…");
    const { proof } = await this.prover("register").prove(w.inputs);
    onPhase?.("submitting");
    const r = await submitRegister(this.client, this.signer, this.address, auditorId, w, proof);
    this.log("Registered.");
    return r.hash;
  }

  /**
   * Moves this account's own public balance into its hidden balance: a deposit
   * into the confidential token (the amount moved is public, like a withdrawal),
   * then a merge so it is spendable at once. Two signatures, no proof needed.
   */
  async deposit(amount: bigint): Promise<{ deposit: string; merge: string }> {
    const me = await this.client.confidentialBalance(this.address);
    if (!me) throw new Error("Register first");
    this.log("Moving it into your hidden balance…");
    const dep = await submitDeposit(this.client, this.signer, this.address, this.address, amount);
    await this.engine.sync();
    this.log("Making it spendable…");
    const m = await submitMerge(this.client, this.signer, this.address);
    return { deposit: dep.hash, merge: m.hash };
  }

  /** Moves the receiving balance into the spendable one (needed before sending or withdrawing). */
  async merge(): Promise<string> {
    const r = await submitMerge(this.client, this.signer, this.address);
    this.log("Received funds are now spendable.");
    return r.hash;
  }

  /** Pays `to` through the inbox: lands in their confidential balance, or is held until they register. */
  async pay(to: string, amount: bigint): Promise<Sent> {
    this.log("Sending payment…");
    return invoke(this.signer, this.asset.inbox, "pay", [addr(this.address), addr(to), i128(amount)]);
  }

  async payInvoice(invoiceHex: string, amount: bigint): Promise<Sent> {
    this.log("Paying invoice…");
    return invoke(this.signer, this.asset.inbox, "pay_invoice", [addr(this.address), bytes32(invoiceHex), i128(amount)]);
  }

  /** Pushes this account's pending credit into its confidential balance. */
  async claim(): Promise<Sent> {
    return invoke(this.signer, this.asset.inbox, "claim", [addr(this.address)]);
  }

  /** Takes the pending credit as plain USDC instead (needs a USDC trustline). */
  async withdrawPending(): Promise<Sent> {
    return invoke(this.signer, this.asset.inbox, "withdraw_pending", [addr(this.address), addr(this.address)]);
  }

  /** Confidential transfer to another registered account: the amount is hidden on chain. */
  async send(to: string, amount: bigint, onPhase?: (p: Phase) => void): Promise<string> {
    const recipient = await this.client.confidentialBalance(to);
    if (!recipient) throw new Error(`That account has not registered for ${this.asset.code} yet. Pay from your public balance instead: the inbox will hold it for them.`);
    const me = await this.client.confidentialBalance(this.address);
    if (!me) throw new Error("Register first");
    const [kAudR, kAudS] = await Promise.all([this.client.auditorKey(recipient.auditorId), this.client.auditorKey(me.auditorId)]);
    const { v, r } = await this.spendable();
    if (v < amount) throw new Error("Not enough spendable balance. Make received funds spendable first.");
    const w = buildTransferWitness({ keys: this.keys, v, r, amount, pvkB: recipient.viewingPublicKey, kAudR, kAudS });
    onPhase?.("proving");
    this.log("Generating the transfer proof…");
    const { proof } = await this.prover("transfer").prove(w.inputs);
    onPhase?.("submitting");
    const t = await submitTransfer(this.client, this.signer, this.address, to, w, proof);
    await this.engine.setSpendable(w.next);
    return t.hash;
  }

  /**
   * Pays an invoice from this account's confidential balance: a confidential
   * transfer to the pool, then a signed note to the pool service saying which
   * invoice it was for. On chain: "this account paid the pool", nothing else.
   */
  async payInvoicePrivately(invoiceId: string, amount: bigint, poolService: string, onPhase?: (p: Phase) => void): Promise<string> {
    const hash = await this.send(D.pool, amount, onPhase);
    this.log("Telling the pool service which invoice this pays…");
    const sig = await this.signer.signMessage(new TextEncoder().encode(privatePaymentMessage(invoiceId, hash)));
    const r = await fetch(`${poolService}/invoices/${invoiceId}/paid-privately`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ txHash: hash, signature: btoa(String.fromCharCode(...sig)) }),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(`Paid the pool (tx ${hash.slice(0, 10)}…) but the pool service did not accept it: ${(j as { error?: string }).error ?? r.statusText}`);
    }
    return hash;
  }

  /** Withdraws from the confidential balance to this account's public balance. The amount is public. */
  async withdraw(amount: bigint, onPhase?: (p: Phase) => void): Promise<string> {
    const me = await this.client.confidentialBalance(this.address);
    if (!me) throw new Error("Register first");
    const kAudS = await this.client.auditorKey(me.auditorId);
    const { v, r } = await this.spendable();
    if (v < amount) throw new Error("Not enough spendable balance. Make received funds spendable first.");
    const w = buildWithdrawWitness({ keys: this.keys, v, r, amount, kAudS });
    onPhase?.("proving");
    this.log("Generating the withdrawal proof…");
    const { proof } = await this.prover("withdraw").prove(w.inputs);
    onPhase?.("submitting");
    const t = await submitWithdraw(this.client, this.signer, this.address, this.address, amount, w, proof);
    await this.engine.setSpendable(w.next);
    return t.hash;
  }

  private async spendable() {
    try {
      await this.engine.sync();
    } catch (e) {
      if (!(e instanceof StateDivergedError && e.report.spendableOk)) throw e;
    }
    return this.engine.spendableForProof();
  }

  /** This account's confidential-token history since the token was deployed (older events from the archive), newest first. */
  async activity(): Promise<Activity[]> {
    return accountActivity(this.client, this.engine, this.keys, this.address, this.asset);
  }

  /** Confidential transfers this account sent or received (full history), for receipts. */
  async disclosableTransfers(): Promise<{ event: DisclosableEvent; role: "sent" | "received"; amount: bigint | null }[]> {
    const { events } = await hybridFetchEvents(this.client, archive, { fromLedger: this.asset.syncFromLedger });
    const cache = new Map<string, unknown>();
    const out: { event: DisclosableEvent; role: "sent" | "received"; amount: bigint | null }[] = [];
    for (const ev of events as ConfidentialEvent[]) {
      if (ev.type !== "transfer") continue;
      if (ev.to === this.address) {
        let amount: bigint | null = null;
        try {
          amount = this.engine.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer;
        } catch {}
        out.push({ event: ev, role: "received", amount });
      } else if (disclosureOriginator(ev).account === this.address) {
        out.push({ event: ev, role: "sent", amount: await sentAmount(this.client, this.keys, ev, cache) });
      }
    }
    return out.reverse();
  }

  /** Proves one payment's amount to whoever made `request`, and nothing else. */
  async receipt(event: DisclosableEvent, request: DisclosureRequest): Promise<DisclosureBundle> {
    this.log("Generating the receipt proof in your browser…");
    if (event.to === this.address) {
      return proveRecipientDisclosure({ keys: this.keys, event, request, prover: this.prover("disclose_recipient") });
    }
    const rec = await this.client.confidentialBalance(event.to);
    if (!rec) throw new Error("The payment's recipient has no confidential account record");
    const o = await proveSenderDisclosure({ keys: this.keys, event, pvkB: rec.viewingPublicKey, request, prover: this.prover("disclose_sender") });
    if (!o.disclosable) throw new Error(`This payment cannot be proven from this wallet (${o.reason})`);
    return o.bundle;
  }

  /** A view key for this account and asset: reads the balance and history, cannot spend. */
  viewKey(): string {
    return encodeViewKey({ address: this.address, asset: this.asset.code, token: this.asset.ctoken, vk: this.keys.vk });
  }

  async destroy(): Promise<void> {
    await Promise.all([...this.provers.values()].map((p) => p.destroy()));
    this.provers.clear();
  }
}



/**
 * Amount of a transfer `keys` sent: re-derive the ephemeral scalar from the
 * viewing key and the event's public nonce, then decrypt with the recipient's
 * public viewing key (the sender side of OpenZeppelin's scheme). Needs only the
 * viewing key, so a view key reads it too.
 */
export async function sentAmount(client: ChainClient, keys: KeyPair, ev: Extract<ConfidentialEvent, { type: "transfer" }>, cache: Map<string, unknown>): Promise<bigint | null> {
  try {
    const sigma = disclosureNonce(ev);
    const rE = senderEphemeralScalar(keys, { rE: ev.rE, sigma });
    if (rE === null) return null;
    if (!cache.has(ev.to)) cache.set(ev.to, await client.confidentialBalance(ev.to));
    const rec = cache.get(ev.to) as Awaited<ReturnType<ChainClient["confidentialBalance"]>>;
    if (!rec) return null;
    const v = decryptWithDomain(ev.vTilde, DOMAIN.TRANSFER_AMOUNT, ecdh(rE, rec.viewingPublicKey), sigma);
    return v < 1n << 127n ? v : null;
  } catch {
    return null;
  }
}

/**
 * One account's history for one asset, decrypted with its keys (the full set,
 * or a view key alone), newest first. Events older than the RPC keeps come from
 * Hushfold's archive.
 */
export async function accountActivity(client: ChainClient, engine: StateEngine, keys: KeyPair, me: string, asset: Asset): Promise<Activity[]> {
  const { events } = await hybridFetchEvents(client, archive, { fromLedger: asset.syncFromLedger });
  const out: Activity[] = [];
  const pvks = new Map<string, unknown>();
  for (const ev of events as ConfidentialEvent[]) {
    const base = { ledger: ev.ledger, txHash: ev.txHash };
    if (ev.type === "transfer" && ev.to === me) {
      let amount: bigint | null = null;
      try {
        amount = engine.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer;
      } catch {
        amount = null;
      }
      out.push({ ...base, kind: "received", counterparty: ev.from, amount });
    } else if (ev.type === "transfer" && ev.from === me) {
      out.push({ ...base, kind: "sent", counterparty: ev.to, amount: await sentAmount(client, keys, ev, pvks) });
    } else if (ev.type === "deposit" && ev.to === me) {
      out.push({ ...base, kind: "deposit", counterparty: ev.from, amount: ev.amount });
    } else if (ev.type === "withdraw" && ev.from === me) {
      out.push({ ...base, kind: "withdraw", counterparty: ev.to, amount: ev.amount });
    } else if (ev.type === "register" && ev.account === me) {
      out.push({ ...base, kind: "register", amount: null });
    } else if (ev.type === "merge" && ev.account === me) {
      out.push({ ...base, kind: "merge", amount: null });
    }
  }
  return out.reverse();
}

/** What the history says the hidden balance should be: money in minus money out. null if any amount is unreadable. */
export function historyTotal(activity: Activity[]): bigint | null {
  let t = 0n;
  for (const a of activity) {
    if (a.kind === "register" || a.kind === "merge") continue;
    if (a.amount === null) return null;
    t += a.kind === "received" || a.kind === "deposit" ? a.amount : -a.amount;
  }
  return t;
}

/** The viewing key of this wallet for its asset, as a code to hand to someone you choose. */
export function viewKeyOf(w: PrivateWallet): string {
  return w.viewKey();
}

// ------------------------------------------------------------ proof receipts ---
export interface ProofRecord {
  circuit: Circuit;
  /** What the proof is for, in words. */
  what: string;
  provingMs: number;
  proofBytes: number;
  publicInputs: number;
  /** The proof was checked in this browser with the circuit's verification key before anything was sent. */
  verifiedHere: boolean;
  verifyMs: number;
  at: number;
}
const WHAT: Record<Circuit, string> = {
  register: "Registration: your keys are well formed",
  transfer: "Private send: the amount is positive, you have it, and both sides' encrypted amounts match",
  withdraw: "Withdrawal: you have the amount, and your new hidden balance is right",
  disclose_recipient: "Receipt: the amount of one payment you received",
  disclose_sender: "Receipt: the amount of one payment you sent",
};
export const PROOF_EVENT = "hushfold:proof";
/**
 * Wraps a prover: times each proof made in the browser, checks it locally
 * before it is used, refuses to hand back a proof that fails that check, and
 * announces a ProofRecord for the proof receipt.
 */
function timed(name: Circuit, p: CircuitProver): CircuitProver {
  const prove = p.prove.bind(p);
  const verify = p.verify.bind(p);
  p.prove = async (inputs) => {
    const t0 = performance.now();
    const r = await prove(inputs);
    const t1 = performance.now();
    const ok = await verify(r);
    const t2 = performance.now();
    if (!ok) throw new Error(`The ${name} proof made in your browser did not verify, so nothing was sent`);
    const rec: ProofRecord = { circuit: name, what: WHAT[name], provingMs: t1 - t0, proofBytes: r.proof.length, publicInputs: r.publicInputs.length, verifiedHere: ok, verifyMs: t2 - t1, at: Date.now() };
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PROOF_EVENT, { detail: rec }));
    return r;
  };
  return p;
}
