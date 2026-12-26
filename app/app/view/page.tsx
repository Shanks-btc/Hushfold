"use client";

import { useEffect, useState } from "react";
import { AddrLink, Button, Card, Note, TxLink } from "@/components/ui";
import { DEPLOYMENT } from "@/lib/config";
import { errMsg, fmt, short } from "@/lib/format";
import type { Activity } from "@/lib/wallet";

interface Loaded {
  address: string;
  code: string;
  inbox: string;
  auditorId: number;
  spendable: bigint;
  receiving: bigint;
  pending: bigint;
  activity: Activity[];
  adds: bigint | null;
  checked: boolean;
}

const WHAT: Record<Activity["kind"], string> = {
  received: "Received privately from",
  sent: "Sent privately to",
  deposit: "Moved in from",
  withdraw: "Withdrawn to",
  register: "Registered",
  merge: "Made received funds spendable",
};

export default function ViewPage() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [data, setData] = useState<Loaded | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  useEffect(() => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h.startsWith("hf-view:")) {
      setCode(h);
      history.replaceState(null, "", location.pathname); // the key doesn't stay in the address bar
      void open(h);
    }
  }, []);

  async function open(c = code) {
    setErr("");
    setData(null);
    setBusy(true);
    try {
      const { openViewKey } = await import("@/lib/viewkey");
      const { accountActivity, historyTotal, clientFor } = await import("@/lib/wallet");
      const { read, addr } = await import("@/lib/soroban");
      const v = await openViewKey(c);
      const state = await v.engine.sync(); // re-commits the decrypted balance against the chain, or throws
      const [activity, pending] = await Promise.all([
        accountActivity(clientFor(v.asset), v.engine, v.keys, v.data.address, v.asset),
        read<bigint>(v.asset.inbox, "pending", [addr(v.data.address)], v.data.address).catch(() => 0n),
      ]);
      setData({
        address: v.data.address,
        code: v.asset.code,
        inbox: v.asset.inbox,
        auditorId: v.auditorId,
        spendable: state.spendable.v,
        receiving: state.receiving.v,
        pending: BigInt(pending ?? 0),
        activity,
        adds: historyTotal(activity),
        checked: true,
      });
    } catch (e) {
      const m = errMsg(e);
      setErr(/diverged|Diverged/.test(m) ? "The history this key reads doesn't add up to the balance on chain, so nothing is shown. Try again in a minute." : m);
    } finally {
      setBusy(false);
    }
  }

  async function statement() {
    if (!data) return;
    setCsvBusy(true);
    try {
      const { statementCsv, download } = await import("@/lib/statement");
      download(`hushfold-${data.code}-${data.address.slice(0, 6)}.csv`, await statementCsv(data.activity, data.address, data.code));
    } finally {
      setCsvBusy(false);
    }
  }

  const total = data ? data.spendable + data.receiving : 0n;
  return (
    <>
      <Card>
        <h1 className="text-lg font-medium text-white">Open a view key</h1>
        <p className="mt-1 text-sm text-mist">
          Someone gave you read access to one of their hidden balances. This page checks the key against their account on chain, then decrypts the balance and every payment here in your
          browser. A view key can read; it can never spend.
        </p>
        <textarea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          rows={3}
          placeholder="hf-view:…"
          aria-label="View key"
          className="mt-4 w-full rounded-md border border-line bg-night p-3 font-mono text-xs outline-none focus:border-signal"
        />
        <div className="mt-3">
          <Button disabled={busy || !code.trim()} onClick={() => void open()}>
            {busy ? "Checking and decrypting…" : "Open"}
          </Button>
        </div>
        {err && <div className="mt-3"><Note tone="warn">{err}</Note></div>}
      </Card>

      {data && (
        <>
          <Card title={`${short(data.address, 5)}'s hidden ${data.code}`} subtitle="Read with a view key. Nobody without the key can see these numbers.">
            <div className="flex items-baseline gap-2">
              <span className="num text-3xl font-medium text-white">{fmt(total)}</span>
              <span className="text-fog">{data.code}</span>
            </div>
            <ul className="mt-3 divide-y divide-line text-sm">
              <li className="flex justify-between py-2"><span className="text-mist">Spendable</span><span className="num font-mono">{fmt(data.spendable)}</span></li>
              <li className="flex justify-between py-2"><span className="text-mist">Received, not yet made spendable</span><span className="num font-mono">{fmt(data.receiving)}</span></li>
              {data.pending > 0n && <li className="flex justify-between py-2"><span className="text-mist">Waiting in the inbox (public, before registering)</span><span className="num font-mono">{fmt(data.pending)}</span></li>}
              <li className="flex justify-between py-2"><span className="text-mist">Auditor id</span><span className="num font-mono">{data.auditorId}</span></li>
            </ul>
            <div className="mt-3 space-y-2">
              <Note tone="ok">Key checked: it matches the viewing key {short(data.address, 4)} registered on chain, and the decrypted balance re-commits to the encrypted balance stored on chain.</Note>
              {data.adds === total ? (
                <Note tone="ok">The {data.activity.filter((a) => a.amount !== null).length} payments below add up exactly to this balance.</Note>
              ) : (
                <Note tone="warn">The payments below add up to {data.adds === null ? "an unknown amount (one can't be read)" : `${fmt(data.adds)} ${data.code}`}, not the balance.</Note>
              )}
            </div>
          </Card>

          <Card
            title={`History (${data.activity.length})`}
            subtitle="Every event since the account registered, oldest events from Hushfold's archive."
            right={<Button kind="secondary" disabled={csvBusy} onClick={() => void statement()}>{csvBusy ? "Preparing…" : "Download statement (CSV)"}</Button>}
          >
            <ul className="rows divide-y divide-line text-sm">
              {data.activity.map((a) => (
                <li key={a.txHash + a.kind} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    {a.kind === "deposit" && a.counterparty === data.inbox ? "Paid in through the inbox" : a.kind === "deposit" && a.counterparty === data.address ? "Moved in from its public balance" : a.kind === "withdraw" && a.counterparty === data.address ? "Withdrawn to its public balance" : a.counterparty === DEPLOYMENT.pool ? (a.kind === "sent" ? "Paid an invoice privately" : "Invoice paid out") : WHAT[a.kind]}{" "}
                    {a.counterparty && a.counterparty !== data.address && a.counterparty !== DEPLOYMENT.pool && a.counterparty !== data.inbox && <AddrLink address={a.counterparty} />}
                  </span>
                  <span className="flex shrink-0 items-center gap-3 whitespace-nowrap">
                    <span className={`num font-mono ${a.kind === "sent" || a.kind === "withdraw" ? "text-fog" : "text-white"}`}>
                      {a.amount === null ? "" : `${a.kind === "sent" || a.kind === "withdraw" ? "−" : "+"}${fmt(a.amount)}`}
                    </span>
                    <TxLink hash={a.txHash} />
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <p className="text-center text-xs text-mist">Decrypted in this browser. The key wasn&apos;t sent to any server.</p>
        </>
      )}
    </>
  );
}
