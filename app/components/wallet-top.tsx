"use client";

/**
 * The top of the wallet, on every app screen once an account is connected:
 * which asset, the sealed balance, and what you do with it: Hide, Receive,
 * Send, Prove (the landing page's four steps), and the private pool.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { lastFee } from "@/lib/sponsor";
import { TxLink } from "./ui";
import { ASSETS } from "@/lib/config";
import { fmt } from "@/lib/format";
import { useWallet } from "./wallet-context";

const ACTIONS: { href: string; label: string; icon: ReactNode }[] = [
  {
    href: "/hide",
    label: "Hide",
    icon: (
      <path d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z" />
    ),
  },
  { href: "/receive", label: "Receive", icon: <path d="M17 7 7 17M7 9v8h8" /> },
  { href: "/pay", label: "Send", icon: <path d="M7 17 17 7M9 7h8v8" /> },
  {
    href: "/prove",
    label: "Prove",
    icon: <path d="M9 12l2 2 4-4M7 4h10a1 1 0 0 1 1 1v14l-3-2-3 2-3-2-3 2V5a1 1 0 0 1 1-1Z" />,
  },
  {
    href: "/pool",
    label: "Pool",
    icon: <path d="M3 9c3-3 6 3 9 0s6 3 9 0M3 15c3-3 6 3 9 0s6 3 9 0" />,
  },
];

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

export function WalletTop() {
  const path = usePathname();
  const { view, asset, setAsset, busy, run, reveal, setReveal } = useWallet();
  const [merged, setMerged] = useState<{ hash: string; sponsored: boolean } | null>(null);
  const code = asset.code;

  return (
    <section className="pt-2 text-center" aria-label={`${code} balance`}>
      <div className="inline-flex rounded-full border border-line bg-night p-0.5" role="radiogroup" aria-label="Asset">
        {ASSETS.map((a) => (
          <button
            key={a.code}
            type="button"
            role="radio"
            aria-checked={code === a.code}
            disabled={busy}
            onClick={() => setAsset(a.code)}
            className={`rounded-full px-3.5 py-1 text-sm transition-colors duration-200 ${code === a.code ? "bg-raised font-medium text-white" : "text-mist hover:text-white"}`}
          >
            {a.code}
          </button>
        ))}
      </div>

      <div className="mt-7 flex min-h-[4.5rem] items-center justify-center" aria-live="polite">
        {!view ? (
          <span className="text-sm text-mist">Opening your {code} balance…</span>
        ) : reveal ? (
          <span key="shown" className="anim-unseal num font-mono font-light leading-none tracking-tight text-signal" style={{ fontSize: "clamp(2.6rem, 12vw, 4.2rem)" }}>
            {fmt(view.spendable)}
          </span>
        ) : (
          <span key="sealed" className="anim-unseal inline-block" aria-label={`${code} balance hidden`}>
            <span className="seal-bar" style={{ width: "11rem", height: "3rem", borderRadius: "0.6rem" }} />
          </span>
        )}
      </div>
      <p className="mt-2 text-sm text-mist">
        Sealed {code}, spendable
        <button type="button" onClick={() => setReveal(!reveal)} className="press ml-2 rounded-full border border-line px-2.5 py-0.5 text-xs text-fog hover:border-fog hover:text-white">
          {reveal ? "Hide amounts" : "Show amounts"}
        </button>
      </p>
      {view && view.receiving > 0n && (
        <p className="mt-3 text-sm text-fog">
          {reveal ? `+${fmt(view.receiving)} ${code}` : "New money"} received, not yet spendable.{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() => void run("Making received funds spendable…", async (w) => { const hash = await w.merge(); setMerged({ hash, sponsored: lastFee.sponsored }); })}
            className="press rounded-full bg-signal px-3 py-1 text-xs font-medium text-night hover:bg-[#F2B657] disabled:opacity-40"
          >
            Make it spendable
          </button>
        </p>
      )}

      {merged && !(view && view.receiving > 0n) && (
        <p className="mt-3 text-sm text-fog">
          Now spendable: <TxLink hash={merged.hash} />
          {merged.sponsored ? <span className="text-mist"> Network fee paid by Hushfold.</span> : null}
        </p>
      )}

      <nav className="mt-8 grid grid-cols-5 gap-1.5" aria-label="Wallet actions">
        {ACTIONS.map((a) => {
          const on = path === a.href;
          return (
            <Link
              key={a.href}
              href={on ? "/app" : a.href}
              aria-current={on ? "page" : undefined}
              className={`press flex flex-col items-center gap-1.5 rounded-2xl border px-1 py-3 text-sm transition-colors duration-200 ${on ? "border-signal bg-signal/10 text-white" : "border-line text-fog hover:border-fog hover:text-white"}`}
            >
              <span className={on ? "text-signal" : ""}>
                <Icon>{a.icon}</Icon>
              </span>
              {a.label}
            </Link>
          );
        })}
      </nav>
    </section>
  );
}

/** The heading of an action panel, with a way back to the wallet home. */
export function PanelHead({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h1 className="text-lg font-medium text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-mist">{subtitle}</p>}
      </div>
      <Link href="/app" aria-label="Back to the wallet" className="press -mr-1 rounded-full p-1.5 text-mist hover:bg-white/5 hover:text-white">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </Link>
    </div>
  );
}
