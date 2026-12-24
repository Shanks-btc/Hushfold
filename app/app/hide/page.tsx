"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card, Field, Note, TxLink } from "@/components/ui";
import { PanelHead } from "@/components/wallet-top";
import { useWallet } from "@/components/wallet-context";
import { fmt, parseUsdc } from "@/lib/format";
import { lastFee } from "@/lib/sponsor";

/** Hide: move money from your public balance into your sealed one. */
export default function HidePage() {
  const { view, asset, run, busy } = useWallet();
  const [amount, setAmount] = useState("");
  const [done, setDone] = useState<{ hash: string; amount: string } | null>(null);
  if (!view) return null;
  const code = asset.code;
  const pub = view.publicBalance;

  return (
    <Card>
      <PanelHead title={`Hide ${code}`} subtitle={`Move ${code} from your public balance into your sealed one. The amount you move in is public; your balance after it is not.`} />
      <div className="mt-5 space-y-3">
        {!view.registered ? (
          <Note>
            Register for {code} first: it takes one proof in your browser. <Link className="text-signal underline" href="/app">Register on the wallet home</Link>.
          </Note>
        ) : pub === null ? (
          <Note tone="warn">Your account has no {code} trustline yet. Add one under Public balances on the wallet home.</Note>
        ) : (
          <>
            <Field label={`Amount (${code})`} value={amount} onChange={setAmount} placeholder="10.00" hint={`Public ${code}: ${Number(pub).toLocaleString("en-US", { maximumFractionDigits: 7 })}`} />
            <Button
              disabled={busy || !amount}
              onClick={() =>
                void run("Hiding…", async (w) => {
                  const r = await w.deposit(parseUsdc(amount));
                  setDone({ hash: r.merge, amount: fmt(parseUsdc(amount)) });
                  setAmount("");
                })
              }
            >
              Hide {amount ? `${amount} ${code}` : ""}
            </Button>
          </>
        )}
        {done && (
          <Note tone="ok">
            {done.amount} {code} hidden and spendable: <TxLink hash={done.hash} />
            {lastFee.sponsored ? <span className="text-mist"> Network fee paid by Hushfold.</span> : null}
          </Note>
        )}
      </div>
    </Card>
  );
}
