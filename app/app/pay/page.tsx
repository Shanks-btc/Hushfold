"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { StrKey } from "@stellar/stellar-sdk";
import { Button, Card, Copy, Field, Note, Tabs, TxLink } from "@/components/ui";
import { PanelHead } from "@/components/wallet-top";
import { useWallet } from "@/components/wallet-context";
import { DEPLOYMENT, POOL_SERVICE_URL } from "@/lib/config";
import { errMsg, fmt, parseUsdc, short } from "@/lib/format";
import { SOURCE_DOMAINS, fetchAttestation, forwarderBytes32, hookData, relay } from "@/lib/cctp";

interface PublicInvoice {
  id: string;
  asset: string;
  label?: string;
  amount?: string;
  status: string;
}

export default function PayPage() {
  return (
    <Suspense fallback={null}>
      <Pay />
    </Suspense>
  );
}

function Pay() {
  const params = useSearchParams();
  const { asset, setAsset } = useWallet();
  useEffect(() => {
    const a = params.get("asset");
    if (a && a.toUpperCase() !== asset.code) setAsset(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [tab, setTab] = useState<"stellar" | "withdraw" | "chain">("stellar");
  const [to, setTo] = useState(params.get("to") ?? "");
  const [invoiceId, setInvoiceId] = useState(params.get("invoice") ?? "");
  const [amount, setAmount] = useState(params.get("amount") ?? "");
  const [invoice, setInvoice] = useState<PublicInvoice | null>(null);
  const [invoiceErr, setInvoiceErr] = useState("");

  useEffect(() => {
    if (!/^[0-9a-f]{64}$/.test(invoiceId)) {
      setInvoice(null);
      return;
    }
    fetch(`${POOL_SERVICE_URL}/invoices/${invoiceId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`invoice not found (${r.status})`))))
      .then((j: PublicInvoice) => {
        setInvoice(j);
        setInvoiceErr("");
        if (j.asset && j.asset !== asset.code) setAsset(j.asset);
        if (j.amount && !amount) setAmount(j.amount);
      })
      .catch((e) => setInvoiceErr(`Could not load the invoice from the invoice service: ${errMsg(e)}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceId]);

  const mode: "account" | "invoice" | null = /^[0-9a-f]{64}$/.test(invoiceId) ? "invoice" : StrKey.isValidEd25519PublicKey(to.trim()) ? "account" : null;

  return (
    <>
      <Card>
        <PanelHead title="Send" subtitle="Pay a member, anyone's Stellar address or an invoice, or move money back to your public balance." />
        <div className="mt-4">
          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              { value: "stellar", label: "Pay" },
              { value: "withdraw", label: "Withdraw" },
              ...(asset.crossChain ? [{ value: "chain" as const, label: "From another chain" }] : []),
            ]}
          />
        </div>
      </Card>

      {tab === "withdraw" ? (
        <Withdraw />
      ) : (
        <>
      <Card title="Who are you paying?">
        <div className="space-y-3">
          {invoice ? (
            <Note>
              Invoice <span className="font-mono">{short(invoice.id, 6)}</span>
              {invoice.label ? `, ${invoice.label}` : ""}
              {invoice.amount ? `, ${invoice.amount} ${invoice.asset}` : `, ${invoice.asset}`} ({invoice.status.replace("_", " ")})
              <button className="ml-2 text-xs text-signal" onClick={() => setInvoiceId("")}>
                pay an account instead
              </button>
            </Note>
          ) : (
            <>
              <Field label="Stellar account" value={to} onChange={setTo} placeholder="G…" mono hint="They do not need to have signed up. If they have not, the inbox holds the payment for them." />
              <Field label="…or an invoice id" value={invoiceId} onChange={(v) => setInvoiceId(v.trim().toLowerCase())} placeholder="64 hex characters" mono />
            </>
          )}
          {invoiceErr && <Note tone="warn">{invoiceErr}</Note>}
        </div>
      </Card>

      {tab === "stellar" || !asset.crossChain ? <FromStellar mode={mode} to={to.trim()} invoiceId={invoiceId} invoiceStatus={invoice?.status ?? null} amount={amount} setAmount={setAmount} /> : <FromChain mode={mode} to={to.trim()} invoiceId={invoiceId} />}
        </>
      )}
    </>
  );
}

function FromStellar({ mode, to, invoiceId, invoiceStatus, amount, setAmount }: { mode: "account" | "invoice" | null; to: string; invoiceId: string; invoiceStatus: string | null; amount: string; setAmount: (s: string) => void }) {
  const { view, asset, run, busy, setStatus } = useWallet();
  const code = asset.code;
  const [source, setSource] = useState<"public" | "hidden">("hidden");
  const [done, setDone] = useState<{ hash: string; net: bigint | null; held: boolean; hidden: boolean } | null>(null);
  const parsed = useMemo(() => {
    try {
      return parseUsdc(amount);
    } catch {
      return null;
    }
  }, [amount]);
  const fee = parsed === null ? null : (parsed * BigInt(asset.feeBps)) / 10_000n;
  const canHidden = !!view?.registered;
  const hidden = source === "hidden" && canHidden;
  // A member-to-member payment from the hidden balance is a plain confidential transfer: no inbox, no fee.
  const charged = hidden && mode === "account" ? 0n : fee;

  return (
    <Card title={hidden ? "From your sealed balance" : "From your public balance"} subtitle={hidden ? "The amount stays hidden on chain. The proof is made in this browser, about 8 seconds." : `${code} from your public balance, sealed on arrival. The inbox fee is ${asset.feeBps / 100}%.`}>
      <div className="space-y-3">
        {view?.registered && (
          <Tabs
            value={source}
            onChange={setSource}
            options={[
              { value: "hidden", label: `Sealed balance` },
              { value: "public", label: `Public ${code}${view.publicBalance !== null ? ` (${Number(view.publicBalance).toLocaleString("en-US", { maximumFractionDigits: 2 })})` : ""}` },
            ]}
          />
        )}
        <Field label={`Amount (${code})`} value={amount} onChange={setAmount} placeholder="25.00" />
        {parsed !== null && charged !== null && (
          <p className="text-sm text-mist">
            They receive <span className="num font-medium">{fmt(parsed - charged)} {code}</span>
            {charged > 0n ? `, fee ${fmt(charged)} ${code}` : ", no fee"}
          </p>
        )}
        {!view ? (
          <Note>Open your wallet above to pay.</Note>
        ) : mode === "invoice" && done ? null : mode === "invoice" && invoiceStatus && invoiceStatus !== "open" ? (
          <Note>This invoice is already {invoiceStatus.replace("_", " ")}. There is nothing to pay.</Note>
        ) : !hidden && view.publicBalance === null ? (
          <Note tone="warn">Your account has no {code} trustline yet. Add one under Public balances on the wallet home, then get test {code} from faucet.circle.com.</Note>
        ) : hidden && parsed !== null && parsed > view.spendable ? (
          <Note tone="warn">
            Your spendable sealed balance is {fmt(view.spendable)} {code}.{view.receiving > 0n ? " Make received funds spendable first (above)." : ""}
          </Note>
        ) : (
          <Button
            disabled={busy || !mode || parsed === null}
            onClick={() =>
              void run("Paying…", async (w) => {
                const phase = (p: "proving" | "submitting") => setStatus(p === "proving" ? "Generating the proof in your browser…" : "Submitting…");
                if (mode === "invoice") {
                  // Check the invoice is still open right before paying, so a second click or a stale page pays nothing.
                  const r = await fetch(`${POOL_SERVICE_URL}/invoices/${invoiceId}`);
                  const j = (await r.json().catch(() => ({}))) as { status?: string };
                  if (!r.ok || j.status !== "open") throw new Error(`This invoice is ${j.status ? `already ${j.status.replace("_", " ")}` : "not available"}. Nothing was sent.`);
                }
                if (hidden) {
                  const hash =
                    mode === "invoice" ? await w.payInvoicePrivately(invoiceId, parsed!, POOL_SERVICE_URL, phase) : await w.send(to, parsed!, phase);
                  setDone({ hash, net: mode === "invoice" ? parsed! - fee! : parsed!, held: false, hidden: true });
                  return;
                }
                const { clientFor } = await import("@/lib/wallet");
                const held = mode === "account" && !(await clientFor(asset).confidentialBalance(to));
                const r = mode === "invoice" ? await w.payInvoice(invoiceId, parsed!) : await w.pay(to, parsed!);
                setDone({ hash: r.hash, net: BigInt((r.result as bigint | number | undefined) ?? 0), held, hidden: false });
                // Tell the invoice service which transaction paid, so it pays the business now.
                if (mode === "invoice") {
                  void fetch(`${POOL_SERVICE_URL}/invoices/${invoiceId}/settle`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ txHash: r.hash }),
                  }).catch(() => undefined);
                }
              })
            }
          >
            Pay {parsed !== null ? `${fmt(parsed)} ${code}` : ""}
            {hidden ? " privately" : ""}
          </Button>
        )}
        {hidden && mode === "account" && <p className="text-xs text-mist">The recipient must have registered: a confidential transfer can only reach a registered account.</p>}
        {done && (
          <Note tone="ok">
            Paid{done.net !== null ? ` ${fmt(done.net)} ${code}${done.hidden ? "" : " after fee"}` : ""}. <TxLink hash={done.hash} />
            {mode === "invoice" ? " The invoice service pays the business by confidential transfer, about 15 seconds after payment." : ""}
            {done.held ? " They have not registered yet, so the inbox is holding it for them. Point them to this app: once they register, they can move it into their confidential balance." : ""}
            {done.hidden ? " The amount is hidden on chain." : ""}
          </Note>
        )}
      </div>
    </Card>
  );
}

function FromChain({ mode, to, invoiceId }: { mode: "account" | "invoice" | null; to: string; invoiceId: string }) {
  const { view, asset, run, busy } = useWallet();
  const [domain, setDomain] = useState(26);
  const [burnTx, setBurnTx] = useState("");
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const hook = mode === "account" ? hookData(asset, { account: to }) : mode === "invoice" ? hookData(asset, { invoice: invoiceId }) : null;

  return (
    <>
      <Card title="1. Burn USDC on your chain with Circle CCTP" subtitle="Call depositForBurnWithHook on Circle's TokenMessengerV2 with these values.">
        {!hook ? (
          <Note>Enter a Stellar account or an invoice id above.</Note>
        ) : (
          <dl className="space-y-2 text-sm">
            <Row k="destinationDomain" v="27" note="Stellar" />
            <Row k="mintRecipient" v={forwarderBytes32()} note="Circle's CctpForwarder on Stellar" />
            <Row k="destinationCaller" v={forwarderBytes32()} note="same" />
            <Row k="hookData" v={hook} note={`forward to the USDC inbox ${short(asset.inbox, 5)}, then ${mode === "invoice" ? "the invoice" : short(to, 5)}`} />
          </dl>
        )}
        <p className="mt-3 text-xs text-mist">
          Tested here from Arc testnet. Other CCTP V2 chains with a Stellar route use the same call; they are listed below but have not been tested by us.
        </p>
      </Card>
      <Card title="2. Relay it into the inbox" subtitle="Once Circle attests the burn (about a minute), anyone can relay it. The inbox mints and deposits in one Stellar transaction.">
        <div className="space-y-3">
          <label className="block text-sm text-fog">
            Source chain
            <select value={domain} onChange={(e) => setDomain(Number(e.target.value))} className="mt-1 block w-full rounded-md border border-line bg-night px-3 py-2 text-sm normal-case tracking-normal">
              {SOURCE_DOMAINS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} (domain {d.id}){d.tested ? "" : ", not tested by us"}
                </option>
              ))}
            </select>
          </label>
          <Field label="Burn transaction hash" value={burnTx} onChange={setBurnTx} placeholder="0x…" mono />
          {!view ? (
            <Note>Connect an account to pay the Stellar fee for the relay.</Note>
          ) : (
            <Button
              disabled={busy || !/^0x[0-9a-fA-F]{64}$/.test(burnTx.trim())}
              onClick={() =>
                void run("Fetching Circle's attestation…", async (w) => {
                  const att = await fetchAttestation(domain, burnTx.trim());
                  if (!att) {
                    setMsg("Not attested yet (or not found). Try again in a minute.");
                    return;
                  }
                  setMsg("");
                  setDone((await relay(w.signer, asset, att.message, att.attestation)).hash);
                })
              }
            >
              Relay into the inbox
            </Button>
          )}
          {msg && <Note tone="warn">{msg}</Note>}
          {done && (
            <Note tone="ok">
              Relayed: <TxLink hash={done} />
            </Note>
          )}
        </div>
      </Card>
    </>
  );
}

function Row({ k, v, note }: { k: string; v: string; note: string }) {
  return (
    <div className="grid grid-cols-[150px_1fr_auto] items-start gap-2">
      <dt className="font-mono text-xs text-mist">{k}</dt>
      <dd className="break-all font-mono text-xs">
        {v}
        <div className="font-sans text-mist">{note}</div>
      </dd>
      <Copy text={v} />
    </div>
  );
}

/** Withdraw: from your sealed balance back to your public one. The amount out is public. */
function Withdraw() {
  const { view, asset, run, busy, setStatus } = useWallet();
  const [amount, setAmount] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const code = asset.code;
  if (!view) return null;
  return (
    <Card title="To your public balance" subtitle={`The amount you take out is public; what is left stays sealed.`}>
      <div className="space-y-3">
        {view.publicBalance === null ? (
          <Note tone="warn">Your account has no {code} trustline yet. Add one under Public balances on the wallet home.</Note>
        ) : (
          <>
            <Field label={`Amount (${code})`} value={amount} onChange={setAmount} placeholder="10.00" />
            <Button
              disabled={busy || !amount}
              onClick={() =>
                void run("Withdrawing…", async (w) => {
                  const phase = (p: "proving" | "submitting") => setStatus(p === "proving" ? "Generating the proof in your browser…" : "Withdrawing…");
                  setDone(await w.withdraw(parseUsdc(amount), phase));
                  setAmount("");
                })
              }
            >
              Withdraw {amount ? `${amount} ${code}` : ""}
            </Button>
          </>
        )}
        {done && (
          <Note tone="ok">
            Withdrawn: <TxLink hash={done} />
          </Note>
        )}
      </div>
    </Card>
  );
}
