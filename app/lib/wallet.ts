/**
 * PrivateWallet: one user's view of Private Inbox, in the browser.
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
import discloseRecipientCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_recipient.json";
import discloseSenderCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_sender.json";
import registerCircuit from "stellar-confidential-token-sdk/circuits/register.json";
import transferCircuit from "stellar-confidential-token-sdk/circuits/transfer.json";
import withdrawCircuit from "stellar-confidential-token-sdk/circuits/withdraw.json";
import { ensureBrowserBackend } from "./bb-loader";
import { DEPLOYMENT as D } from "./config";
import type { AppSigner } from "./signers";
import { addr, bytes32, i128, invoke, publicBalances, read, type Sent } from "./soroban";

export type Log = (msg: string) => void;

/** Must match operator/src/pool-service.ts. */
export function privatePaymentMessage(invoice: string, txHash: string): string {
  return `Private Inbox: my confidential transfer ${txHash} pays invoice ${invoice}`;
}
export type Phase = "proving" | "submitting";

export interface WalletView {
  address: string;
  kind: AppSigner["kind"];
  registered: boolean;
  auditorId: number | null;
  receiving: bigint;
  spendable: bigint;
  /** USDC the inbox is holding for this account until it registers. */
  pending: bigint;
  publicUsdc: string | null;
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

const client = new ChainClient({
  rpcUrl: D.rpcUrl,
  networkPassphrase: D.networkPassphrase,
  contracts: { token: D.ctoken, verifier: D.verifier, auditor: D.auditorRegistry },
} as never);

/** Derives `sk` from the signer's SEP-53 signature (twice for an external wallet, to catch non-determinism). */
async function deriveSecret(signer: AppSigner, log: Log): Promise<bigint> {
  const message = skSigningMessage(D.ctoken, signer.publicKey);
  const payload = sep53Payload(message);
  const pk = Keypair.fromPublicKey(signer.publicKey);
  const rounds = signer.kind === "freighter" ? 2 : 1;
  const sigs: Uint8Array[] = [];
  for (let i = 0; i < rounds; i++) {
    if (signer.kind === "freighter") log(`Approve the key message in Freighter (${i + 1} of ${rounds})…`);
    const sig = await signer.signMessage(message);
    if (!pk.verify(Buffer.from(payload), Buffer.from(sig))) {
      throw new Error("The wallet's signature does not match this account, so no key was derived");
    }
    sigs.push(sig);
  }
  if (sigs.length === 2 && !sigs[0]!.every((b, i) => b === sigs[1]![i])) {
    throw new Error("The wallet returned two different signatures for the same message; keys from it could not be recovered later");
  }
  return deriveSk(sigs[0]!, D.ctoken, signer.publicKey).sk;
}

export class PrivateWallet {
  private provers = new Map<Circuit, CircuitProver>();

  private constructor(
    readonly signer: AppSigner,
    private keys: KeyPair,
    private engine: StateEngine,
    private store: LocalStorageStore,
    private log: Log,
  ) {}

  get address(): string {
    return this.signer.publicKey;
  }

  static async connect(signer: AppSigner, log: Log): Promise<PrivateWallet> {
    ensureBrowserBackend();
    const addrF = addressToField(D.ctoken);
    const skKey = `pi:sk:${D.ctoken}:${signer.publicKey}`;
    const onchain = await client.confidentialBalance(signer.publicKey);
    const fits = (k: KeyPair) => !onchain || onchain.spendingKey.equals(k.Y);
    const cached = localStorage.getItem(skKey);
    let keys = cached ? deriveKeys(fromHex(cached), addrF) : null;
    if (keys && !fits(keys)) {
      localStorage.removeItem(skKey);
      keys = null;
    }
    if (!keys) {
      keys = deriveKeys(await deriveSecret(signer, log), addrF);
      if (!fits(keys)) throw new Error("This account is registered under a different key than this wallet derives");
      localStorage.setItem(skKey, toHex32(keys.sk));
    }
    const store = new LocalStorageStore(`pi:state:${D.ctoken}:`);
    const engine = new StateEngine({ client, store, keys, address: signer.publicKey, fromLedger: D.deployedAtLedger });
    return new PrivateWallet(signer, keys, engine, store, log);
  }

  private prover(name: Circuit): CircuitProver {
    let p = this.provers.get(name);
    if (!p) {
      // Disclosure proofs are verified off chain in the ZK flavour their pinned
      // keys record; token proofs must not be, or the on-chain verifier rejects.
      p = proverFromArtifact(CIRCUITS[name] as never, { zk: name.startsWith("disclose_") });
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
      client.confidentialBalance(this.address),
      publicBalances(this.address),
      read<bigint>(D.inbox, "pending", [addr(this.address)], this.address).catch(() => 0n),
    ]);
    return {
      address: this.address,
      kind: this.signer.kind,
      registered: onchain !== null,
      auditorId: onchain?.auditorId ?? null,
      receiving: state.receiving.v,
      spendable: state.spendable.v,
      pending: BigInt(pending ?? 0),
      publicUsdc: pub?.usdc ?? null,
      xlm: pub?.xlm ?? "0",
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
    const r = await submitRegister(client, this.signer, this.address, auditorId, w, proof);
    this.log("Registered.");
    return r.hash;
  }

  /** Moves the receiving balance into the spendable one (needed before sending or withdrawing). */
  async merge(): Promise<string> {
    const r = await submitMerge(client, this.signer, this.address);
    this.log("Received funds are now spendable.");
    return r.hash;
  }

  /** Pays `to` through the inbox: lands in their confidential balance, or is held until they register. */
  async pay(to: string, amount: bigint): Promise<Sent> {
    this.log("Sending payment…");
    return invoke(this.signer, D.inbox, "pay", [addr(this.address), addr(to), i128(amount)]);
  }

  async payInvoice(invoiceHex: string, amount: bigint): Promise<Sent> {
    this.log("Paying invoice…");
    return invoke(this.signer, D.inbox, "pay_invoice", [addr(this.address), bytes32(invoiceHex), i128(amount)]);
  }

  /** Pushes this account's pending credit into its confidential balance. */
  async claim(): Promise<Sent> {
    return invoke(this.signer, D.inbox, "claim", [addr(this.address)]);
  }

  /** Takes the pending credit as plain USDC instead (needs a USDC trustline). */
  async withdrawPending(): Promise<Sent> {
    return invoke(this.signer, D.inbox, "withdraw_pending", [addr(this.address), addr(this.address)]);
  }

  /** Confidential transfer to another registered account: the amount is hidden on chain. */
  async send(to: string, amount: bigint, onPhase?: (p: Phase) => void): Promise<string> {
    const recipient = await client.confidentialBalance(to);
    if (!recipient) throw new Error("That account has not registered yet. Use Pay instead: the inbox will hold it for them.");
    const me = await client.confidentialBalance(this.address);
    if (!me) throw new Error("Register first");
    const [kAudR, kAudS] = await Promise.all([client.auditorKey(recipient.auditorId), client.auditorKey(me.auditorId)]);
    const { v, r } = await this.spendable();
    if (v < amount) throw new Error("Not enough spendable balance. Make received funds spendable first.");
    const w = buildTransferWitness({ keys: this.keys, v, r, amount, pvkB: recipient.viewingPublicKey, kAudR, kAudS });
    onPhase?.("proving");
    this.log("Generating the transfer proof…");
    const { proof } = await this.prover("transfer").prove(w.inputs);
    onPhase?.("submitting");
    const t = await submitTransfer(client, this.signer, this.address, to, w, proof);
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

  /** Withdraws from the confidential balance to this account's public USDC. The amount is public. */
  async withdraw(amount: bigint, onPhase?: (p: Phase) => void): Promise<string> {
    const me = await client.confidentialBalance(this.address);
    if (!me) throw new Error("Register first");
    const kAudS = await client.auditorKey(me.auditorId);
    const { v, r } = await this.spendable();
    if (v < amount) throw new Error("Not enough spendable balance. Make received funds spendable first.");
    const w = buildWithdrawWitness({ keys: this.keys, v, r, amount, kAudS });
    onPhase?.("proving");
    this.log("Generating the withdrawal proof…");
    const { proof } = await this.prover("withdraw").prove(w.inputs);
    onPhase?.("submitting");
    const t = await submitWithdraw(client, this.signer, this.address, this.address, amount, w, proof);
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

  /** This account's confidential-token history (about a week, the RPC's retention), newest first. */
  async activity(): Promise<Activity[]> {
    const { events } = await hybridFetchEvents(client, undefined, { fromLedger: D.deployedAtLedger });
    const me = this.address;
    const out: Activity[] = [];
    const pvks = new Map<string, Awaited<ReturnType<typeof client.confidentialBalance>>>();
    for (const ev of events as ConfidentialEvent[]) {
      const base = { ledger: ev.ledger, txHash: ev.txHash };
      if (ev.type === "transfer" && ev.to === me) {
        let amount: bigint | null = null;
        try {
          amount = this.engine.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer;
        } catch {
          amount = null;
        }
        out.push({ ...base, kind: "received", counterparty: ev.from, amount });
      } else if (ev.type === "transfer" && ev.from === me) {
        out.push({ ...base, kind: "sent", counterparty: ev.to, amount: await this.sentAmount(ev, pvks) });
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

  /** Confidential transfers this account sent or received (recent week), for receipts. */
  async disclosableTransfers(): Promise<{ event: DisclosableEvent; role: "sent" | "received"; amount: bigint | null }[]> {
    const { events } = await hybridFetchEvents(client, undefined, { fromLedger: D.deployedAtLedger });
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
        out.push({ event: ev, role: "sent", amount: await this.sentAmount(ev, cache) });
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
    const rec = await client.confidentialBalance(event.to);
    if (!rec) throw new Error("The payment's recipient has no confidential account record");
    const o = await proveSenderDisclosure({ keys: this.keys, event, pvkB: rec.viewingPublicKey, request, prover: this.prover("disclose_sender") });
    if (!o.disclosable) throw new Error(`This payment cannot be proven from this wallet (${o.reason})`);
    return o.bundle;
  }

  /**
   * Amount of a transfer this wallet sent: re-derive the ephemeral scalar from
   * this wallet's keys and the event's public nonce, then decrypt with the
   * recipient's viewing key (the sender side of OpenZeppelin's scheme).
   */
  private async sentAmount(ev: Extract<ConfidentialEvent, { type: "transfer" }>, cache: Map<string, unknown>): Promise<bigint | null> {
    try {
      const sigma = disclosureNonce(ev);
      const rE = senderEphemeralScalar(this.keys, { rE: ev.rE, sigma });
      if (rE === null) return null;
      if (!cache.has(ev.to)) cache.set(ev.to, await client.confidentialBalance(ev.to));
      const rec = cache.get(ev.to) as Awaited<ReturnType<typeof client.confidentialBalance>>;
      if (!rec) return null;
      const v = decryptWithDomain(ev.vTilde, DOMAIN.TRANSFER_AMOUNT, ecdh(rE, rec.viewingPublicKey), sigma);
      return v < 1n << 127n ? v : null;
    } catch {
      return null;
    }
  }

  async destroy(): Promise<void> {
    await Promise.all([...this.provers.values()].map((p) => p.destroy()));
    this.provers.clear();
  }
}

export { client as chainClient };
