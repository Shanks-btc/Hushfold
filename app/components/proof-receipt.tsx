"use client";

import { useEffect, useState } from "react";
import { PROOF_EVENT, type ProofRecord } from "@/lib/wallet";

const KEY = "hf:proofs";
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const s = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** Shows what each zero-knowledge proof made in this browser was, how long it took, and that it was checked here first. */
export function ProofReceipt() {
  const [list, setList] = useState<ProofRecord[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setList(JSON.parse(sessionStorage.getItem(KEY) ?? "[]"));
    } catch {}
    const on = (e: Event) => {
      const rec = (e as CustomEvent<ProofRecord>).detail;
      setList((l) => {
        const next = [rec, ...l].slice(0, 8);
        try {
          sessionStorage.setItem(KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    };
    window.addEventListener(PROOF_EVENT, on);
    return () => window.removeEventListener(PROOF_EVENT, on);
  }, []);
  if (!list.length) return null;
  const p = list[0]!;
  const fresh = Date.now() - p.at < 10 * 60_000;
  if (!fresh && !open) return null;
  return (
    <section aria-label="Proof made in your browser" className="rounded-2xl border border-line bg-surface p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium text-white">Proof made in your browser</p>
          <p className="mt-0.5 text-mist">{p.what}.</p>
        </div>
        {list.length > 1 && (
          <button type="button" onClick={() => setOpen(!open)} className="link-u shrink-0 text-xs text-fog hover:text-white">
            {open ? "Hide" : `All ${list.length}`}
          </button>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-night px-2 py-2"><dt className="text-[11px] text-mist">Proving time</dt><dd className="num font-mono text-white">{s(p.provingMs)}</dd></div>
        <div className="rounded-xl bg-night px-2 py-2"><dt className="text-[11px] text-mist">Proof size</dt><dd className="num font-mono text-white">{kb(p.proofBytes)}</dd></div>
        <div className="rounded-xl bg-night px-2 py-2"><dt className="text-[11px] text-mist">Checked here</dt><dd className="font-mono text-signal">{p.verifiedHere ? `yes, ${s(p.verifyMs)}` : "no"}</dd></div>
      </dl>
      <p className="mt-2 text-xs text-mist">
        {p.circuit.startsWith("disclose_")
          ? "UltraHonk proof. Your keys and the amount never left this browser; the person you send the receipt to checks it themselves."
          : `UltraHonk proof with ${p.publicInputs} public inputs. Your keys and the amount never left this browser; the token's verifier contract checks the proof again on chain.`}
      </p>
      {open && (
        <ul className="mt-3 divide-y divide-line text-xs">
          {list.map((r) => (
            <li key={r.at} className="flex justify-between gap-2 py-1.5">
              <span className="text-fog">{r.circuit.replace("_", " ")}</span>
              <span className="num font-mono text-mist">{s(r.provingMs)} · {kb(r.proofBytes)} · {r.verifiedHere ? "checked" : "not checked"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
