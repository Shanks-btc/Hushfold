"use client";

import { useEffect, useState } from "react";
import { AddrLink, Button, Card, Copy, Field, Note } from "@/components/ui";
import { QR } from "@/components/qr";
import { errMsg, fmt, parseUsdc } from "@/lib/format";
import type { FundsAttestation, FundsRequest } from "@/lib/pool";

const KEY = "hf:funds-request";

export default function FundsPage() {
  const [name, setName] = useState("");
  const [min, setMin] = useState("");
  const [code, setCode] = useState<"XLM" | "USDC">("XLM");
  const [req, setReq] = useState<FundsRequest | null>(null);
  const [text, setText] = useState("");
  const [att, setAtt] = useState<FundsAttestation | null | undefined>(undefined);
  const [contract, setContract] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void import("@/lib/pool").then((lib) => {
      setContract(lib.FUNDS_CONTRACT);
      try {
        const r = JSON.parse(localStorage.getItem(KEY) ?? "null") as FundsRequest | null;
        if (r) {
          setReq(r);
          setText(lib.encodeFundsRequest(r));
        }
      } catch {
        /* none yet */
      }
    });
  }, []);

  async function make() {
    setErr("");
    setAtt(undefined);
    try {
      const lib = await import("@/lib/pool");
      const r = lib.newFundsRequest(name, code, parseUsdc(min));
      localStorage.setItem(KEY, JSON.stringify(r));
      setReq(r);
      setText(lib.encodeFundsRequest(r));
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  async function check() {
    if (!req) return;
    setErr("");
    setBusy(true);
    try {
      const lib = await import("@/lib/pool");
      setAtt(await lib.readFunds(req));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Card>
        <h1 className="text-xl font-medium text-white">Ask for proof of funds</h1>
        <p className="mt-1 text-sm text-mist">
          Ask someone to prove they hold at least an amount in Hushfold&apos;s private pool, without seeing how much they have, their notes or their address. Their browser proves it with Hushfold&apos;s own zero-knowledge circuit, and a Hushfold contract checks the proof on chain. You need no wallet.
        </p>
      </Card>
      {err && <Note tone="warn">{err}</Note>}

      <Card title="1. Make a request and send it to them" subtitle="It names you, the minimum and a fresh random number. A proof made for anyone else or any other amount won't count for yours.">
        <div className="space-y-3">
          <Field label="Your name or company" value={name} onChange={setName} placeholder="Lagos Rentals Ltd" />
          <div className="flex gap-2 text-sm" role="radiogroup" aria-label="Asset">
            {(["XLM", "USDC"] as const).map((c) => (
              <button key={c} type="button" role="radio" aria-checked={code === c} onClick={() => setCode(c)} className={`press rounded-full border px-3 py-1 ${code === c ? "border-signal text-white" : "border-line text-mist hover:text-white"}`}>{c}</button>
            ))}
          </div>
          <Field label={`At least (${code})`} value={min} onChange={setMin} placeholder="300" />
          <Button kind={req ? "secondary" : "primary"} disabled={!name.trim() || !min.trim()} onClick={() => void make()}>
            {req ? "New request" : "Make request"}
          </Button>
          {req && text && (
            <div className="rounded-xl border border-line p-3">
              <p className="text-sm text-white">Prove you hold at least {fmt(BigInt(req.min))} {req.code}, for {req.label}</p>
              <div className="mt-2 flex items-start gap-2">
                <code className="flex-1 break-all rounded-md bg-night p-2 text-[11px]">{text}</code>
                <Copy text={text} />
              </div>
              <div className="mt-2 flex justify-center"><QR text={text} label="QR code for the proof-of-funds request" size={150} /></div>
              <p className="mt-2 text-xs text-mist">They paste it on their Pool page, under Prove funds.</p>
            </div>
          )}
        </div>
      </Card>

      {req && (
        <Card title="2. Check it on chain" subtitle="Reads the attestation for your request from Hushfold's proof-of-funds contract.">
          <Button disabled={busy} onClick={() => void check()}>{busy ? "Reading the contract…" : "Check"}</Button>
          {att === null && <p className="mt-3 text-sm text-fog">Nothing recorded for this request yet.</p>}
          {att && (
            <div className="mt-3 space-y-2 text-sm">
              <Note tone={att.stillUnspent ? "ok" : "warn"}>
                Verified on chain: they held at least <span className="num font-medium">{fmt(att.threshold)} {req.code}</span> in the pool at ledger {att.ledger} ({new Date(att.timestamp * 1000).toLocaleString()}).{" "}
                {att.stillUnspent ? "Those notes are still unspent now." : "Some of those notes have been spent since."}
              </Note>
              <p className="text-xs text-mist">Contract: {contract && <AddrLink address={contract} />}. The proof was checked by the contract itself, which also asked the pool that its root is real and the notes unspent.</p>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
