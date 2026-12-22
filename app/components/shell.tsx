"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ASSETS, DEPLOYMENT } from "@/lib/config";
import { short } from "@/lib/format";
import { Button, Note } from "./ui";
import { useWallet } from "./wallet-context";

const NAV = [
  { href: "/app", label: "Balance" },
  { href: "/pay", label: "Pay" },
  { href: "/receive", label: "Receive" },
  { href: "/prove", label: "Prove" },
  { href: "/auditor", label: "Auditor" },
  { href: "/how", label: "How it works" },
];

function Mark() {
  // A slip of paper folded over its own amount: the name in one glyph.
  return (
    <svg viewBox="0 0 28 28" className="h-7 w-7" aria-hidden>
      <rect x="1" y="1" width="26" height="26" rx="6" fill="#6A8BFF" />
      <path d="M7.5 6.5h9l4 4v11a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1v-14a1 1 0 0 1 1-1z" fill="#F3F5FB" />
      <path d="M16.5 6.5v3a1 1 0 0 0 1 1h3z" fill="#9AA3C7" />
      <rect x="9" y="13" width="7" height="1.6" rx=".8" fill="#121A33" />
      <rect x="9" y="17" width="9.5" height="2.6" rx=".8" fill="#9AA3C7" />
    </svg>
  );
}

function Logo() {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2.5">
      <Mark />
      <span className="whitespace-nowrap font-semibold text-white">Hushfold</span>
      <span className="hidden rounded border border-warn/50 px-1.5 text-xs text-warn sm:inline">{DEPLOYMENT.network}</span>
    </Link>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (path === "/") {
    return (
      <div className="mx-auto max-w-6xl px-5 pb-16">
        <header className="flex items-center justify-between py-6">
          <Logo />
          <nav className="flex items-center gap-5 text-sm">
            <Link href="/how" className="hidden text-fog hover:text-white sm:inline">
              How it works
            </Link>
            <Link href="/app" className="whitespace-nowrap rounded-md bg-signal px-3.5 py-1.5 font-medium text-night hover:bg-[#8AA3FF]">
              Open the app
            </Link>
          </nav>
        </header>
        <main>{children}</main>
        <footer className="mt-12 border-t border-line pt-6 text-sm text-mist">
          Hushfold runs on Stellar testnet. Built for Stellar Hacks: Full Orbit.
        </footer>
      </div>
    );
  }
  return <AppShell path={path}>{children}</AppShell>;
}

function AppShell({ path, children }: { path: string; children: ReactNode }) {
  const { signer, asset, setAsset, status, error, busy, connect, disconnect } = useWallet();
  return (
    <div className="mx-auto max-w-3xl px-5 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3 py-6">
        <Logo />
        <div className="flex items-center gap-2">
          {signer ? (
            <>
              <span className="font-mono text-xs text-mist" title={signer.publicKey}>
                {signer.kind === "test" ? "test account " : ""}
                {short(signer.publicKey, 5)}
              </span>
              <Button kind="ghost" onClick={disconnect}>
                Disconnect
              </Button>
            </>
          ) : (
            <>
              <Button kind="secondary" disabled={busy} onClick={() => void connect("test")}>
                Use a test account
              </Button>
              <Button disabled={busy} onClick={() => void connect("freighter")}>
                Connect Freighter
              </Button>
            </>
          )}
        </div>
      </header>
      <div className="flex flex-col gap-3 border-b border-line sm:flex-row sm:items-end sm:justify-between">
        <nav className="-mb-px flex max-w-full items-end gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm ${path === n.href ? "border-signal font-medium text-white" : "border-transparent text-mist hover:text-white"}`}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="order-first inline-flex self-start rounded-md border border-line bg-night p-0.5 sm:order-none sm:mb-2 sm:self-auto" role="radiogroup" aria-label="Asset">
          {ASSETS.map((a) => (
            <button
              key={a.code}
              type="button"
              role="radio"
              aria-checked={asset.code === a.code}
              disabled={busy}
              onClick={() => setAsset(a.code)}
              className={`rounded px-2.5 py-1 text-sm ${asset.code === a.code ? "bg-raised font-medium text-white" : "text-mist hover:text-white"}`}
            >
              {a.code}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 space-y-2" aria-live="polite">
        {status && <Note>{status}</Note>}
        {error && <Note tone="warn">{error}</Note>}
      </div>
      <main className="mt-4 space-y-4">{children}</main>
    </div>
  );
}
