"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AddrLink, Button, Card, Field, Note, TxLink } from "@/components/ui";
import { BalanceTicket } from "@/components/ticket";
import { useWallet } from "@/components/wallet-context";
import { DEPLOYMENT, ASSETS } from "@/lib/config";
import { fmt, parseUsdc } from "@/lib/format";
import { addTrustline } from "@/lib/signers";
import type { Activity } from "@/lib/wallet";
import { lastFee, sponsorInfo } from "@/lib/sponsor";

export default function AppHome() {
  const { signer, view, connect, busy } = useWallet();
  if (!signer) {
    return (
      <Card title="Connect an account" subtitle="Use Freighter, or a test account created in this browser (testnet only).">
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void connect("freighter")}>
            Connect Freighter
          </Button>
          <Button kind="secondary" disabled={busy} onClick={() => void connect("test")}>
            Use a test account
          </Button>
        </div>
      </Card>
    );
  }
  return view ? <Dashboard /> : null;
}

function Dashboard() {
  const { view, wallet, asset, run, busy, setStatus } = useWallet();
  const code = asset.code;
  const [auditorId, setAuditorId] = useState(String(DEPLOYMENT.defaultAuditorId));
  const [sendTo, setSendTo] = useState("");
  const [sendAmt, setSendAmt] = useState("");
  const [wdAmt, setWdAmt] = useState("");
  const [depAmt, setDepAmt] = useState("");
  const [last, setLast] = useState<{ label: string; hash: string } | null>(null);
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [reveal, setReveal] = useState(false);
  const [feesPaid, setFeesPaid] = useState(false);
  useEffect(() => {
    sponsorInfo().then((i) => setFeesPaid(!!i.sponsor));
  }, []);

  useEffect(() => {
    if (!wallet) return;
    wallet.activity().then(setActivity).catch(() => setActivity([]));
  }, [wallet, view?.receiving, view?.spendable]);
  useEffect(() => setActivity(null), [wallet]);

  if (!view || !wallet) return null;
  const phase = (verb: string) => (p: "proving" | "submitting") => setStatus(p === "proving" ? `Generating the proof in your browser…` : `${verb}…`);

  return (
    <>
      <BalanceTicket
        code={code}
        address={view.address}
        spendable={fmt(view.spendable)}
        receiving={fmt(view.receiving)}
        auditorId={view.auditorId}
        reveal={reveal}
        onToggle={() => setReveal((r) => !r)}
        action={
          view.receiving > 0n ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run("Making received funds spendable…", async (w) => setLast({ label: "Made spendable", hash: await w.merge() }))}
              className="rounded-full bg-signal px-3.5 py-1.5 text-xs font-medium text-night hover:bg-[#F2B657] disabled:opacity-40"
            >
              Make it spendable
            </button>
          ) : null
        }
      />
      {feesPaid && <p className="-mt-2 text-xs text-mist">Network fees for your Hushfold actions are paid by Hushfold, so you don&apos;t need XLM for them.</p>}
      {!view.registered && (
        <Note>You have no confidential {code} account yet. Register below to receive {code} privately.</Note>
      )}
      {view.health !== "ok" && (
        <Note tone="warn">Your local copy of the balance could not be fully checked against the chain ({view.health}). Refresh in a moment.</Note>
      )}

      {last && (
        <Note tone="ok">
          {last.label}: <TxLink hash={last.hash} />
          {lastFee.sponsored ? <span className="text-mist"> Network fee paid by Hushfold.</span> : null}
        </Note>
      )}

      {view.pending > 0n && (
        <Card title={`${fmt(view.pending)} ${code} is waiting for you in the inbox`} subtitle={`Someone paid you before you registered for ${code}.`}>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || !view.registered}
              onClick={() => void run("Moving it into your confidential balance…", async (w) => setLast({ label: "Claimed", hash: (await w.claim()).hash }))}
            >
              Move it into my confidential balance
            </Button>
            <Button
              kind="secondary"
              disabled={busy || view.publicBalance === null}
              onClick={() => void run(`Taking it as plain ${code}…`, async (w) => setLast({ label: `Withdrawn as plain ${code}`, hash: (await w.withdrawPending()).hash }))}
            >
              Take it as plain {code}
            </Button>
          </div>
          {!view.registered && <p className="mt-2 text-xs text-mist">Register below first to keep it private.</p>}
        </Card>
      )}

      {!view.registered && (
        <Card title={`Register to receive ${code} privately`} subtitle={`Creates your confidential ${code} account (one per asset). The proof is generated in your browser (a few seconds).`}>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field
              label="Auditor id"
              value={auditorId}
              onChange={setAuditorId}
              hint={`The auditor whose key can read your payments. ${DEPLOYMENT.defaultAuditorId} is the operator's default; a business can register its own key and use its id.`}
            />
            <Button
              disabled={busy || !/^\d+$/.test(auditorId)}
              onClick={() => void run("Registering…", async (w) => setLast({ label: "Registered", hash: await w.register(Number(auditorId), phase("Registering")) }))}
            >
              Register
            </Button>
          </div>
        </Card>
      )}

      {view.registered && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Card title="Hide money" subtitle={`From your public ${code} balance into your hidden one.`}>
            <div className="space-y-3">
              <Field label={`Amount (${code})`} value={depAmt} onChange={setDepAmt} placeholder="10.00" />
              <Button
                disabled={busy || !depAmt || view.publicBalance === null}
                onClick={() =>
                  void run("Hiding…", async (w) => {
                    const r = await w.deposit(parseUsdc(depAmt));
                    setLast({ label: "Hidden and spendable", hash: r.merge });
                    setDepAmt("");
                  })
                }
              >
                Hide
              </Button>
              <p className="text-xs text-mist">The amount you move in is public; your balance after it is not.</p>
            </div>
          </Card>
          <Card title="Send privately" subtitle="To another registered account. The amount is hidden on chain.">
            <div className="space-y-3">
              <Field label="To" value={sendTo} onChange={setSendTo} placeholder="G…" mono />
              <Field label={`Amount (${code})`} value={sendAmt} onChange={setSendAmt} placeholder="10.00" />
              <Button
                disabled={busy || !sendTo || !sendAmt}
                onClick={() =>
                  void run("Sending…", async (w) => {
                    setLast({ label: "Sent privately", hash: await w.send(sendTo.trim(), parseUsdc(sendAmt), phase("Sending")) });
                    setSendAmt("");
                  })
                }
              >
                Send privately
              </Button>
            </div>
          </Card>
          <Card title="Withdraw" subtitle={`Back to your public ${code} balance. The withdrawn amount is public.`}>
            <div className="space-y-3">
              <Field label={`Amount (${code})`} value={wdAmt} onChange={setWdAmt} placeholder="10.00" />
              <Button
                disabled={busy || !wdAmt || view.publicBalance === null}
                onClick={() =>
                  void run("Withdrawing…", async (w) => {
                    setLast({ label: "Withdrawn", hash: await w.withdraw(parseUsdc(wdAmt), phase("Withdrawing")) });
                    setWdAmt("");
                  })
                }
              >
                Withdraw
              </Button>
              {view.publicBalance === null && <p className="text-xs text-mist">Needs a {code} trustline (see below).</p>}
            </div>
          </Card>
        </div>
      )}

      <Card title="Public balances" subtitle="Visible to everyone, like any Stellar account.">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          {ASSETS.map((a) => {
            const bal = view.publicAll[a.code];
            return (
              <div key={a.code} className="flex items-center gap-2">
                <span className="text-mist">{a.code}</span>
                {bal === null || bal === undefined ? (
                  <Button kind="secondary" disabled={busy} onClick={() => void run(`Adding a ${a.code} trustline…`, (w) => addTrustline(w.signer, a.code, setStatus))}>
                    Add {a.code} trustline
                  </Button>
                ) : (
                  <span className="num font-medium">{Number(bal).toLocaleString("en-US", { maximumFractionDigits: 7 })}</span>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <a className="text-signal hover:underline" href="https://faucet.circle.com" target="_blank" rel="noreferrer">
            Get test USDC and EURC from Circle's faucet
          </a>
          <Link className="text-signal hover:underline" href="/pay">
            Pay someone
          </Link>
        </div>
      </Card>

      <Card title={`${code} activity`} subtitle="Last 7 days.">
        {activity === null ? (
          <p className="text-sm text-mist">Loading…</p>
        ) : activity.length === 0 ? (
          <p className="text-sm text-mist">Nothing yet.</p>
        ) : (
          <ul className="rows divide-y divide-line text-sm">
            {activity.slice(0, 30).map((a) => (
              <li key={a.txHash + a.kind} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {label(a, asset.inbox, view.address)} {a.counterparty && a.counterparty !== view.address && <AddrLink address={a.counterparty} />}
                </span>
                <span className="flex items-center gap-3">
                  <span className="num font-mono text-sm">
                    {a.amount === null ? "" : reveal ? <span key="r" className="anim-unseal inline-block">{`${fmt(a.amount)} ${code}`}</span> : <span key="s" className="anim-unseal seal-bar w-[4em]" aria-label="amount hidden" />}
                  </span>
                  <TxLink hash={a.txHash} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function label(a: Activity, inbox: string, me?: string): string {
  switch (a.kind) {
    case "received":
      return "Received privately from";
    case "sent":
      return "Sent privately to";
    case "deposit":
      return a.counterparty === inbox ? "Paid in through the inbox" : a.counterparty === me ? "Hidden from your public balance" : "Deposit from";
    case "withdraw":
      return a.counterparty && a.counterparty !== me ? "Withdrew to" : "Withdrew to your public balance";
    case "register":
      return "Registered";
    case "merge":
      return "Made funds spendable";
  }
}
