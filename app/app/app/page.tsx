"use client";

import { useEffect, useState } from "react";
import { AddrLink, Button, Card, Field, Note, TxLink } from "@/components/ui";
import { useWallet } from "@/components/wallet-context";
import { DEPLOYMENT, ASSETS } from "@/lib/config";
import { fmt } from "@/lib/format";
import { addTrustline } from "@/lib/signers";
import { historyTotal, type Activity } from "@/lib/wallet";
import { lastFee, sponsorInfo } from "@/lib/sponsor";

export default function AppHome() {
  const { signer, view } = useWallet();
  return signer && view ? <Dashboard /> : null;
}

function Dashboard() {
  const { view, wallet, asset, run, busy, setStatus, reveal } = useWallet();
  const code = asset.code;
  const [auditorId, setAuditorId] = useState(String(DEPLOYMENT.defaultAuditorId));
  const [last, setLast] = useState<{ label: string; hash: string } | null>(null);
  const [activity, setActivity] = useState<Activity[] | null>(null);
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

      <Card title="Public balances" subtitle="Visible to everyone, like any Stellar account. Hide moves them into your sealed balance.">
        <ul className="divide-y divide-line text-sm">
          {ASSETS.map((a) => {
            const bal = view.publicAll[a.code];
            return (
              <li key={a.code} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-fog">{a.code}</span>
                {bal === null || bal === undefined ? (
                  <Button kind="secondary" disabled={busy} onClick={() => void run(`Adding a ${a.code} trustline…`, (w) => addTrustline(w.signer, a.code, setStatus))}>
                    Add {a.code} trustline
                  </Button>
                ) : (
                  <span className="num font-mono">{Number(bal).toLocaleString("en-US", { maximumFractionDigits: 7 })}</span>
                )}
              </li>
            );
          })}
        </ul>
        <a className="link-u mt-3 inline-block text-sm text-signal" href="https://faucet.circle.com" target="_blank" rel="noreferrer">
          Get test USDC and EURC from Circle&apos;s faucet
        </a>
      </Card>

      <Card
        title={`${code} activity`}
        subtitle="Everything since you registered, decrypted in this browser."
        right={activity && activity.length > 0 ? <StatementButton activity={activity} address={view.address} code={code} /> : undefined}
      >
        {activity && activity.length > 0 && view.health === "ok" && (
          historyTotal(activity) === view.spendable + view.receiving ? (
            <p className="mb-2 text-xs text-signal">These payments add up exactly to your hidden balance of {reveal ? `${fmt(view.spendable + view.receiving)} ${code}` : "…"}.</p>
          ) : (
            <p className="mb-2 text-xs text-mist">Refreshing: the newest payment may not be listed yet.</p>
          )
        )}
        {activity === null ? (
          <p className="text-sm text-mist">Loading…</p>
        ) : activity.length === 0 ? (
          <p className="text-sm text-mist">Nothing yet.</p>
        ) : (
          <ul className="rows divide-y divide-line text-sm">
            {activity.slice(0, 50).map((a) => (
              <li key={a.txHash + a.kind} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {label(a, asset.inbox, view.address)} {a.counterparty && a.counterparty !== view.address && a.counterparty !== DEPLOYMENT.pool && <AddrLink address={a.counterparty} />}
                </span>
                <span className="flex shrink-0 items-center gap-3 whitespace-nowrap">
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
      {feesPaid && <p className="text-center text-xs text-mist">Network fees for your Hushfold actions are paid by Hushfold, so you don&apos;t need XLM for them.</p>}
    </>
  );
}

function StatementButton({ activity, address, code }: { activity: Activity[]; address: string; code: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      kind="secondary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { statementCsv, download } = await import("@/lib/statement");
          download(`hushfold-${code}-${address.slice(0, 6)}.csv`, await statementCsv(activity, address, code));
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Preparing…" : "Statement (CSV)"}
    </Button>
  );
}

function label(a: Activity, inbox: string, me?: string): string {
  switch (a.kind) {
    case "received":
      return a.counterparty === DEPLOYMENT.pool ? "Invoice paid out to you" : "Received privately from";
    case "sent":
      return a.counterparty === DEPLOYMENT.pool ? "Paid an invoice privately" : "Sent privately to";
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
