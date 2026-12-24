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
];

const LANDING_NAV = [
  { href: "/#hold", label: "Hold" },
  { href: "/#receive", label: "Receive" },
  { href: "/#send", label: "Send" },
  { href: "/#prove", label: "Prove" },
  { href: "/#checked", label: "Checked" },
];

function Mark() {
  // A slip of paper folded over its own amount: the name in one glyph.
  return (
    <svg viewBox="0 0 28 28" className="h-7 w-7" aria-hidden>
      <path d="M4 7.5a2.5 2.5 0 0 1 2.5-2.5h15A2.5 2.5 0 0 1 24 7.5v13a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 4 20.5z" fill="#EDEAE3" />
      <path d="M4.6 6.2 14 14l9.4-7.8" fill="none" stroke="#16161A" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="14" cy="14.6" r="4.2" fill="#E8A53F" />
      <circle cx="14" cy="14.6" r="1.6" fill="#16161A" opacity=".55" />
    </svg>
  );
}

function Logo() {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2.5">
      <Mark />
      <span className="whitespace-nowrap font-medium tracking-tight text-white">Hushfold</span>
      <span className="hidden rounded border border-warn/50 px-1.5 text-xs text-warn sm:inline">{DEPLOYMENT.network}</span>
    </Link>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (path === "/") {
    return (
      <div className="grain min-h-screen">
        <header className="sticky top-0 z-20 border-b border-white/5 bg-night/80 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-5 py-4">
            <Logo />
            <nav className="hidden items-center gap-7 text-sm text-mist md:flex">
              {LANDING_NAV.map((n) => (
                <a key={n.href} href={n.href} className="link-u pb-0.5 hover:text-white">
                  {n.label}
                </a>
              ))}
            </nav>
            <Link href="/app" className="press whitespace-nowrap rounded-full border border-signal/60 px-4 py-1.5 text-sm font-medium text-white hover:bg-signal hover:text-night">
              Open Hushfold
            </Link>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-5">{children}</main>
        <footer className="mx-auto mt-16 flex max-w-7xl flex-col gap-3 border-t border-line px-5 py-8 text-sm text-mist sm:flex-row sm:justify-between">
          <span>Hushfold, the confidential wallet for Stellar. Live on testnet.</span>
          <span>
            Built for Stellar Hacks: Full Orbit.{" "}
            <a className="link-u text-fog hover:text-white" href="https://github.com/Shanks-btc/Hushfold" target="_blank" rel="noreferrer">
              Source on GitHub
            </a>
          </span>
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
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors duration-200 ${path === n.href ? "border-signal font-medium text-white" : "border-transparent text-mist hover:text-white"}`}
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
              className={`rounded px-2.5 py-1 text-sm transition-colors duration-200 ${asset.code === a.code ? "bg-raised font-medium text-white" : "text-mist hover:text-white"}`}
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
