"use client";

import { useEffect, useState } from "react";
import { Button, Card, Field, Note, TxLink } from "@/components/ui";
import { useWallet } from "@/components/wallet-context";
import { errMsg, fmt, parseUsdc, short } from "@/lib/format";
import type { DonationPage } from "@/lib/pool";

export default function Donate() {
  const { signer, busy: walletBusy, connect } = useWallet();
  const [page, setPage] = useState<DonationPage | null>(null);
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ hash: string; deposit?: string; amount: bigint } | null>(null);

  useEffect(() => {
    void import("@/lib/pool")
      .then((lib) => {
        const p = lib.readDonationPage(location.search);
        setPage(p);
        if (p.amounts[0]) setAmount(p.amounts[1] ?? p.amounts[0]);
      })
      .catch((e) => setErr(errMsg(e)));
  }, []);

  let parsed: bigint | null = null;
  try {
    parsed = amount.trim() ? parseUsdc(amount) : null;
  } catch {
    parsed = null;
  }

  async function give() {
    if (!page || !signer || parsed === null) return;
    setErr("");
    setDone(null);
    setBusy(true);
    try {
      const lib = await import("@/lib/pool");
      const s = await lib.openPool(signer, setStatus);
      const r = await lib.donate(s, page.code, page.to, parsed, setStatus);
      setDone({ ...r, amount: parsed });
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  const own = signer && page && signer.publicKey === page.to;

  return (
    <>
      <Card>
        <p className="text-xs text-mist">Private donation</p>
        <h1 className="mt-1 text-2xl font-medium text-white">{page?.name || (page ? short(page.to) : "…")}</h1>
        {page?.message && <p className="mt-2 text-sm text-fog">{page.message}</p>}
        <p className="mt-3 text-xs text-mist">
          Through Hushfold&apos;s private pool, nobody can see who you donated to. A zero-knowledge proof made in your browser authorizes it, and Hushfold&apos;s relay sends it. The name above is what the creator wrote; the money goes to {page ? <span className="font-mono">{short(page.to)}</span> : "their address"}.
        </p>
      </Card>

      {status && <Note>{status}</Note>}
      {err && <Note tone="warn">{err}</Note>}

      {page && !done && (
        <Card title={`Give ${page.code}`}>
          <div className="space-y-3">
            {page.amounts.length > 0 && (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Amount">
                {page.amounts.map((a) => (
                  <button key={a} type="button" role="radio" aria-checked={amount === a} onClick={() => setAmount(a)} className={`press rounded-full border px-4 py-1.5 text-sm ${amount === a ? "border-signal text-white" : "border-line text-mist hover:text-white"}`}>
                    {a} {page.code}
                  </button>
                ))}
              </div>
            )}
            <Field label={`Amount (${page.code})`} value={amount} onChange={setAmount} placeholder="5" />
            {signer ? (
              <>
                <Button disabled={busy || walletBusy || parsed === null || !!own} onClick={() => void give()}>
                  Donate {parsed !== null ? `${fmt(parsed)} ${page.code}` : ""} privately
                </Button>
                <p className="text-xs text-mist">
                  {own
                    ? "This is your own donation page."
                    : "If your pool balance doesn't cover it, the amount plus the pool fee moves in from your public balance first. That step shows your account and the amount, as any deposit does; it doesn't show who you gave to. Hushfold pays the network fees."}
                </p>
              </>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button disabled={walletBusy} onClick={() => void connect("test")}>Use a test account</Button>
                <Button kind="secondary" disabled={walletBusy} onClick={() => void connect("wallet")}>Connect a wallet</Button>
              </div>
            )}
          </div>
        </Card>
      )}

      {done && page && (
        <Card title="Thank you">
          <Note tone="ok">
            {fmt(done.amount)} {page.code} donated privately: <TxLink hash={done.hash} />
          </Note>
          <p className="mt-2 text-xs text-mist">
            The donation transaction names only Hushfold&apos;s relay: not you, not {page.name || "the creator"}, not the amount.
            {done.deposit ? <> Your deposit into the pool, which is public: <TxLink hash={done.deposit} />.</> : null}
          </p>
        </Card>
      )}
    </>
  );
}
