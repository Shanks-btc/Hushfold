"use client";

import { useEffect, useState } from "react";
import { Button, Card, Copy, Field, Note } from "@/components/ui";
import { fmt } from "@/lib/format";
import type { PoolReceiptCheck, PoolRequest } from "@/lib/pool";

const REQ_KEY = "hf:pool-request";

function Row({ ok, label, warn }: { ok: boolean; label: string; warn?: boolean }) {
  return (
    <li className="flex items-start gap-2">
      <span aria-hidden className={ok ? "text-ok" : warn ? "text-signal" : "text-warn"}>{ok ? "✓" : warn ? "!" : "✕"}</span>
      <span className={ok ? "text-fog" : "text-white"}>{label}</span>
    </li>
  );
}

export default function VerifyPoolReceipt() {
  const [name, setName] = useState("");
  const [req, setReq] = useState<PoolRequest | null>(null);
  const [code, setCode] = useState("");
  const [receipt, setReceipt] = useState("");
  const [res, setRes] = useState<PoolReceiptCheck | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const r = JSON.parse(localStorage.getItem(REQ_KEY) ?? "null") as PoolRequest | null;
      if (r) {
        setReq(r);
        setName(r.label);
        void import("@/lib/pool").then((lib) => setCode(lib.encodePoolRequest(r)));
      }
    } catch {
      /* none yet */
    }
  }, []);

  async function makeRequest() {
    setErr("");
    try {
      const lib = await import("@/lib/pool");
      const r = lib.newPoolRequest(name);
      localStorage.setItem(REQ_KEY, JSON.stringify(r));
      setReq(r);
      setCode(lib.encodePoolRequest(r));
      setRes(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function check() {
    if (!req) return;
    setErr("");
    setRes(null);
    setBusy(true);
    try {
      const lib = await import("@/lib/pool");
      setRes(await lib.checkPoolReceipt(receipt, req));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Card>
        <h1 className="text-xl font-medium text-white">Check a private-pool receipt</h1>
        <p className="mt-1 text-sm text-mist">
          Someone paid you, or says they hold money, in Hushfold&apos;s private pool. Ask them for a receipt: a zero-knowledge proof that they own one note in the pool and its amount, made for you. You need no wallet. You learn that one note, nothing else they hold.
        </p>
      </Card>
      {err && <Note tone="warn">{err}</Note>}

      <Card title="1. Make a request code and send it to them" subtitle="It names you and carries a fresh random number. A receipt made for anyone else, or for an older request, won't pass here.">
        <div className="space-y-3">
          <Field label="Your name or company" value={name} onChange={setName} placeholder="Ada's Design Studio" />
          <Button kind={req ? "secondary" : "primary"} disabled={!name.trim()} onClick={() => void makeRequest()}>
            {req ? "New request code" : "Make request code"}
          </Button>
          {code && (
            <div className="flex items-start gap-2">
              <code className="flex-1 break-all rounded-md bg-night p-2 text-[11px]">{code}</code>
              <Copy text={code} />
            </div>
          )}
        </div>
      </Card>

      <Card title="2. Paste the receipt they send back">
        <textarea
          value={receipt}
          onChange={(e) => setReceipt(e.target.value)}
          rows={3}
          aria-label="Pool receipt"
          placeholder="hf-poolproof:…"
          className="w-full rounded-md border border-line bg-night p-3 font-mono text-xs outline-none focus:border-signal"
        />
        <div className="mt-3">
          <Button disabled={busy || !req || !receipt.trim()} onClick={() => void check()}>
            {busy ? "Checking the proof…" : "Check it"}
          </Button>
        </div>
      </Card>

      {res && (
        <Card title={res.ok ? "Verified" : "Not verified"}>
          {res.ok && (
            <div className="mb-3 flex items-baseline gap-2">
              <span className="num text-3xl font-medium text-white">{fmt(res.amount)}</span>
              <span className="text-fog">{res.code} in one note they own in the pool</span>
            </div>
          )}
          <ul className="space-y-1.5 text-sm">
            <Row ok={res.proof} label="The Groth16 proof verifies against the pool's published disclosure key" />
            <Row ok={res.context} label="Who it is for, why and the nonce match what the proof committed to" />
            <Row ok={res.forYou} label={res.forYou ? `Made for your request (${res.label})` : `Made for another request${res.label ? ` (“${res.label}”)` : ""}`} />
            <Row ok={res.root} label="The pool state it proves against is in the pool's history on chain" />
            <Row ok={res.unspent} warn label={res.unspent ? "The note is still unspent" : "The note has been spent since: they owned it when they made the receipt"} />
          </ul>
        </Card>
      )}
    </>
  );
}
