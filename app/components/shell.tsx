"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { DEPLOYMENT } from "@/lib/config";
import { short } from "@/lib/format";
import { Button, Note } from "./ui";
import { useWallet } from "./wallet-context";

const NAV = [
  { href: "/", label: "Balance" },
  { href: "/pay", label: "Pay" },
  { href: "/receive", label: "Receive" },
  { href: "/prove", label: "Prove" },
  { href: "/auditor", label: "Auditor" },
  { href: "/how", label: "How it works" },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { view, status, error, busy, connect, disconnect } = useWallet();
  return (
    <div className="mx-auto max-w-3xl px-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3 py-6">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-white">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 13h4l2 3h4l2-3h4" />
              <path d="M4 13 6.5 6.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" />
            </svg>
          </span>
          <span className="font-semibold tracking-tight">Private Inbox</span>
          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900">{DEPLOYMENT.network}</span>
        </Link>
        <div className="flex items-center gap-2">
          {view ? (
            <>
              <span className="font-mono text-xs text-neutral-600" title={view.address}>
                {view.kind === "test" ? "test account " : ""}
                {short(view.address, 5)}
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
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${path === n.href ? "border-ink font-medium" : "border-transparent text-neutral-500 hover:text-ink"}`}
          >
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="space-y-2">
        {status && <Note>{status}</Note>}
        {error && <Note tone="warn">{error}</Note>}
      </div>
      <main className="mt-4 space-y-4">{children}</main>
    </div>
  );
}
