"use client";

import { useEffect, useState } from "react";
import { Button, Card, Copy, Field, Note } from "@/components/ui";
import { QR } from "@/components/qr";
import { useWallet } from "@/components/wallet-context";
import { PanelHead } from "@/components/wallet-top";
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
const listMessage = (ts: number) => `Hushfold: list my invoices at ${ts}`;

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
      setErr(`Could not load your invoices from the invoice service: ${errMsg(e)}`);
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
    // Refresh statuses; for anything not yet paid out, ask the service to settle it now.
    Promise.all(
      list.map((i) =>
        (i.status === "paid_out"
          ? fetch(`${POOL_SERVICE_URL}/invoices/${i.id}`)
          : fetch(`${POOL_SERVICE_URL}/invoices/${i.id}/settle`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }))
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => (j ? { ...i, status: j.status } : i))
          .catch(() => i),
      ),
    ).then(setMine);
  }, [view]);

  if (!view) return null;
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
      setErr(`The invoice service did not answer at ${POOL_SERVICE_URL}: ${errMsg(e)}`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <Card>
        <PanelHead title={`Receive ${asset.code}`} subtitle="Share your link or an invoice. Payments land in your sealed balance; the person paying needs nothing new." />
      </Card>
      {!view.registered && <Note tone="warn">You have not registered for {asset.code} yet. Payments will wait in the inbox until you do (register on the wallet home).</Note>}
      <Card title="Your address" subtitle="Your Stellar account. Paste it into Send on another wallet to pay you privately.">
        <div className="flex items-center gap-2">
          <code className="flex-1 break-all rounded-md bg-night px-3 py-2 text-xs">{view.address}</code>
          <Copy text={view.address} />
        </div>
      </Card>
      <Card title={`Your ${asset.code} payment link`} subtitle={`Anyone can pay you ${asset.code} with it${asset.crossChain ? ", from Stellar or another chain" : ""}. Your balance stays hidden.`}>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-md bg-night px-3 py-2 text-xs">{link}</code>
          <Copy text={link} />
        </div>
        <div className="mt-3 flex justify-center">
          <QR text={link} label={`QR code for your ${asset.code} payment link`} />
        </div>
      </Card>
      <Card title={`Create ${asset.code === "XLM" ? "an" : "a"} ${asset.code} invoice`} subtitle="The payer pays a shared pool; it pays you by confidential transfer.">
        <div className="grid gap-3">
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
      </Card>
      {(
        <Card
          title="Your invoices"
          subtitle="Kept by the invoice service. Sign with your wallet to load them on any device."
          right={
            <Button kind="secondary" disabled={loadingAll} onClick={() => void loadAll()}>
              {loadingAll ? "Loading…" : "Load my invoices"}
            </Button>
          }
        >
          {mine.length === 0 && <p className="text-sm text-mist">None in this browser yet.</p>}
          <ul className="rows divide-y divide-line text-sm">
            {mine.map((i) => {
              const url = `${origin}/pay?invoice=${i.id}`;
              return (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-mono text-xs">{short(i.id, 6)}</span> {i.label ?? ""} {i.amount ? `, ${i.amount} ${i.asset ?? "USDC"}` : `, ${i.asset ?? "USDC"}`}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="rounded-md bg-night px-2 py-0.5 text-xs">{(i.status ?? "open").replace("_", " ")}</span>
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
