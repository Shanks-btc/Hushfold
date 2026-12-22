"use client";

import { useEffect, useState } from "react";
import { Button, Card, Copy, Field, Note } from "@/components/ui";
import { useWallet } from "@/components/wallet-context";
import { POOL_SERVICE_URL } from "@/lib/config";
import { errMsg, short } from "@/lib/format";

interface MyInvoice {
  id: string;
  asset?: string;
  label?: string;
  amount?: string;
  status?: string;
}

const KEY = (a: string) => `pi:invoices:${a}`;
/** Must match operator/src/pool-service.ts. */
const listMessage = (ts: number) => `Private Inbox: list my invoices at ${ts}`;

export default function ReceivePage() {
  const { view, wallet, asset } = useWallet();
  const [loadingAll, setLoadingAll] = useState(false);

  async function loadAll() {
    if (!wallet) return;
    setErr("");
    setLoadingAll(true);
    try {
      const ts = Math.floor(Date.now() / 1000);
      const sig = await wallet.signer.signMessage(new TextEncoder().encode(listMessage(ts)));
      const q = new URLSearchParams({ business: wallet.address, ts: String(ts), sig: btoa(String.fromCharCode(...sig)) });
      const r = await fetch(`${POOL_SERVICE_URL}/invoices?${q}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? r.statusText);
      const list: MyInvoice[] = (j as MyInvoice[]).map((i) => ({ id: i.id, asset: i.asset, label: i.label, amount: i.amount, status: i.status }));
      localStorage.setItem(KEY(wallet.address), JSON.stringify(list));
      setMine(list);
    } catch (e) {
      setErr(`Could not load your invoices from the pool service: ${errMsg(e)}`);
    } finally {
      setLoadingAll(false);
    }
  }
  const [origin, setOrigin] = useState("");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [mine, setMine] = useState<MyInvoice[]>([]);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (!view) return;
    const list: MyInvoice[] = JSON.parse(localStorage.getItem(KEY(view.address)) ?? "[]");
    setMine(list);
    // Refresh statuses from the pool service.
    Promise.all(
      list.map((i) =>
        fetch(`${POOL_SERVICE_URL}/invoices/${i.id}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => (j ? { ...i, status: j.status } : i))
          .catch(() => i),
      ),
    ).then(setMine);
  }, [view]);

  if (!view) return <Note>Connect an account to get your payment link and create invoices.</Note>;
  const link = `${origin}/pay?to=${view.address}&asset=${asset.code}`;

  async function create() {
    setErr("");
    setCreating(true);
    try {
      const r = await fetch(`${POOL_SERVICE_URL}/invoices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ business: view!.address, asset: asset.code, label: label || undefined, amount: amount || undefined }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? r.statusText);
      const next = [{ id: j.id, asset: j.asset, label: j.label, amount: j.amount, status: j.status }, ...mine];
      localStorage.setItem(KEY(view!.address), JSON.stringify(next));
      setMine(next);
      setLabel("");
      setAmount("");
    } catch (e) {
      setErr(`The pool service did not answer at ${POOL_SERVICE_URL}: ${errMsg(e)}`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Receive</h1>
      {!view.registered && <Note tone="warn">You have not registered for {asset.code} yet. Payments will wait in the inbox until you do (Balance page).</Note>}
      <Card title={`Your ${asset.code} payment link`} subtitle={`Anyone can pay you ${asset.code} with it${asset.crossChain ? ", from Stellar or another chain" : ""}. Payments name your account on chain; your balance stays hidden.`}>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-lg bg-paper px-3 py-2 text-xs">{link}</code>
          <Copy text={link} />
        </div>
      </Card>
      <Card title={`Create a ${asset.code} invoice`} subtitle="Invoice payments go through the operator's pool and reach you by confidential transfer. The chain never shows that you were paid, or how much.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="What is it for?" value={label} onChange={setLabel} placeholder="Logo design, invoice 0042" />
          <Field label={`Amount (${asset.code}, optional)`} value={amount} onChange={setAmount} placeholder="150.00" />
        </div>
        <div className="mt-3">
          <Button disabled={creating} onClick={() => void create()}>
            Create invoice
          </Button>
        </div>
        {err && (
          <div className="mt-3">
            <Note tone="warn">{err}</Note>
          </div>
        )}
        <p className="mt-3 text-xs text-neutral-500">
          The operator&apos;s pool service records which business each invoice belongs to and holds paid funds until its next payout round (about
          10 seconds). That is the trade for hiding you on chain.
        </p>
      </Card>
      {(
        <Card
          title="Your invoices"
          subtitle="Kept by the pool service. Signing in with your wallet loads them on any device."
          right={
            <Button kind="secondary" disabled={loadingAll} onClick={() => void loadAll()}>
              {loadingAll ? "Loading…" : "Load from the pool service"}
            </Button>
          }
        >
          {mine.length === 0 && <p className="text-sm text-neutral-500">None in this browser yet.</p>}
          <ul className="divide-y divide-line text-sm">
            {mine.map((i) => {
              const url = `${origin}/pay?invoice=${i.id}`;
              return (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-mono text-xs">{short(i.id, 6)}</span> {i.label ?? ""} {i.amount ? `· ${i.amount} ${i.asset ?? "USDC"}` : `· ${i.asset ?? "USDC"}`}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="rounded-md bg-paper px-2 py-0.5 text-xs">{(i.status ?? "open").replace("_", " ")}</span>
                    <Copy text={url} label="Copy pay link" />
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}
