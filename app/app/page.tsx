"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Card, Field, Note, TxLink, AddrLink } from "@/components/ui";
import { useWallet } from "@/components/wallet-context";
import { DEPLOYMENT, ASSETS } from "@/lib/config";
import { fmt, parseUsdc } from "@/lib/format";
import { addTrustline } from "@/lib/signers";
import type { Activity } from "@/lib/wallet";

export default function Home() {
  const { signer, view } = useWallet();
  if (!signer) return <Welcome />;
  return view ? <Dashboard /> : null;
}

function Welcome() {
  return (
    <>
      <section className="py-6">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Get paid on Stellar without putting your balance on display.</h1>
        <p className="mt-3 max-w-xl text-neutral-600">
          On Stellar every account balance is public. Private Inbox lands your USDC, EURC or XLM in a confidential balance instead: only
          you, and an auditor you choose, can read it. Anyone can pay you, even before you sign up.
        </p>
      </section>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card title="Pay anyone">
          <p className="text-sm text-neutral-600">From any Stellar account, or in USDC from another chain through Circle&apos;s CCTP. If they have not joined yet, the inbox holds it for them.</p>
        </Card>
        <Card title="Invoices that name no one">
          <p className="text-sm text-neutral-600">Invoice payments go through a pool and reach the business with a confidential transfer, so the chain never shows who was paid.</p>
        </Card>
        <Card title="Your auditor, your key">
          <p className="text-sm text-neutral-600">Each business picks the auditor key that can read its payments. Nobody else can.</p>
        </Card>
      </div>
      <Note>Connect Freighter, or use a test account created in this browser (testnet only). Test USDC and EURC come from Circle&apos;s faucet; test XLM from Friendbot.</Note>
    </>
  );
}

function Dashboard() {
  const { view, wallet, asset, run, busy, setStatus } = useWallet();
  const code = asset.code;
  const [auditorId, setAuditorId] = useState(String(DEPLOYMENT.defaultAuditorId));
  const [sendTo, setSendTo] = useState("");
  const [sendAmt, setSendAmt] = useState("");
  const [wdAmt, setWdAmt] = useState("");
  const [last, setLast] = useState<{ label: string; hash: string } | null>(null);
  const [activity, setActivity] = useState<Activity[] | null>(null);

  useEffect(() => {
    if (!wallet) return;
    wallet.activity().then(setActivity).catch(() => setActivity([]));
  }, [wallet, view?.receiving, view?.spendable]);
  useEffect(() => setActivity(null), [wallet]);

  if (!view || !wallet) return null;
  const phase = (verb: string) => (p: "proving" | "submitting") => setStatus(p === "proving" ? `Generating the proof in your browser…` : `${verb}…`);

  return (
    <>
      <Card
        title="Confidential balance"
        subtitle="Stored on chain as commitments. Decrypted here, in your browser."
        right={view.registered ? <span className="rounded-md bg-green-50 px-2 py-0.5 text-xs text-green-800">Registered · auditor {view.auditorId}</span> : null}
      >
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-xs uppercase tracking-wide text-neutral-500">Spendable</div>
            <div className="num mt-1 text-3xl font-semibold">{fmt(view.spendable)} <span className="text-base font-normal text-neutral-500">{code}</span></div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide text-neutral-500">Received, not yet spendable</div>
            <div className="num mt-1 text-3xl font-semibold">{fmt(view.receiving)} <span className="text-base font-normal text-neutral-500">{code}</span></div>
          </div>
        </div>
        {view.receiving > 0n && (
          <div className="mt-4">
            <Button disabled={busy} onClick={() => void run("Making received funds spendable…", async (w) => setLast({ label: "Made spendable", hash: await w.merge() }))}>
              Make {fmt(view.receiving)} {code} spendable
            </Button>
          </div>
        )}
        {view.health !== "ok" && (
          <div className="mt-3">
            <Note tone="warn">Your local copy of the balance could not be fully checked against the chain ({view.health}). Refresh in a moment.</Note>
          </div>
        )}
      </Card>

      {last && (
        <Note tone="ok">
          {last.label}: <TxLink hash={last.hash} />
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
          {!view.registered && <p className="mt-2 text-xs text-neutral-500">Register below first to keep it private.</p>}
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
        <div className="grid gap-4 sm:grid-cols-2">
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
              {view.publicBalance === null && <p className="text-xs text-neutral-500">Needs a {code} trustline (see below).</p>}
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
                <span className="text-neutral-500">{a.code}</span>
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
          <a className="text-accent hover:underline" href="https://faucet.circle.com" target="_blank" rel="noreferrer">
            Test USDC and EURC: Circle faucet (pick Stellar) →
          </a>
          <Link className="text-accent hover:underline" href="/pay">
            Pay someone →
          </Link>
        </div>
      </Card>

      <Card title={`${code} activity`} subtitle="About the last week (the RPC's history window).">
        {activity === null ? (
          <p className="text-sm text-neutral-500">Loading…</p>
        ) : activity.length === 0 ? (
          <p className="text-sm text-neutral-500">Nothing yet.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {activity.slice(0, 30).map((a) => (
              <li key={a.txHash + a.kind} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {label(a, asset.inbox)} {a.counterparty && <AddrLink address={a.counterparty} />}
                </span>
                <span className="flex items-center gap-3">
                  <span className="num">{a.amount === null ? "" : `${fmt(a.amount)} ${code}`}</span>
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

function label(a: Activity, inbox: string): string {
  switch (a.kind) {
    case "received":
      return "Received privately from";
    case "sent":
      return "Sent privately to";
    case "deposit":
      return a.counterparty === inbox ? "Paid in through the inbox" : "Deposit from";
    case "withdraw":
      return "Withdrew to";
    case "register":
      return "Registered";
    case "merge":
      return "Made funds spendable";
  }
}
