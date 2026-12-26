"use client";

import Link from "next/link";
import { ProofReceipt } from "@/components/proof-receipt";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { DEPLOYMENT } from "@/lib/config";
import { short } from "@/lib/format";
import { Button, Note } from "./ui";
import { useWallet } from "./wallet-context";
import { WalletTop } from "./wallet-top";

const LANDING_NAV = [
  { href: "/#hold", label: "Hold" },
  { href: "/#receive", label: "Receive" },
  { href: "/#send", label: "Send" },
  { href: "/#prove", label: "Prove" },
  { href: "/#pool", label: "Pool" },
  { href: "/#checked", label: "Checked" },
  { href: "/docs", label: "Docs" },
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
  if (path === "/" || path === "/docs") {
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
            <a className="link-u mr-4 text-fog hover:text-white" href="/docs">
              Docs
            </a>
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

function AppShell({ children, path }: { path: string; children: ReactNode }) {
  const { signer, status, error, busy, connect, disconnect } = useWallet();
  // The view-key page is for someone given read access: no wallet needed.
  const readOnly = path === "/view";
  return (
    <div className="mx-auto max-w-[30rem] px-4 pb-24">
      <header className="flex items-center justify-between gap-3 py-5">
        <Logo />
        <div className="flex items-center gap-1.5">
          {signer && (
            <AddressChip address={signer.publicKey} test={signer.kind === "test"} />
          )}
          <HelpMenu />
          {signer && (
            <button type="button" onClick={disconnect} aria-label="Disconnect" title="Disconnect" className="press rounded-full p-1.5 text-mist hover:bg-white/5 hover:text-white">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
                <path d="M12 3v8M7.5 6.3a7 7 0 1 0 9 0" />
              </svg>
            </button>
          )}
        </div>
      </header>
      {readOnly ? null : signer ? (
        <WalletTop />
      ) : (
        <section className="mt-6 rounded-3xl border border-line bg-surface p-6 text-center">
          <h1 className="text-xl font-medium text-white">Open your confidential wallet</h1>
          <p className="mt-1 font-mono text-sm text-signal">Private payments and balances on Stellar.</p>
          <p className="mt-3 text-sm text-mist">Use Freighter, or a test account made in this browser. Testnet only, and you need no XLM: Hushfold pays the network fees.</p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button disabled={busy} onClick={() => void connect("test")}>
              Use a test account
            </Button>
            <Button kind="secondary" disabled={busy} onClick={() => void connect("freighter")}>
              Connect Freighter
            </Button>
          </div>
          <ImportTestAccount />
          <a href="/docs" className="link-u mt-5 inline-block text-sm text-mist hover:text-white">
            Read the docs
          </a>
        </section>
      )}
      <div className="mt-5 space-y-2" aria-live="polite">
        {status && <Note>{status}</Note>}
        {error && <Note tone="warn">{error}</Note>}
        {!readOnly && <ProofReceipt />}
      </div>
      <main className="mt-4 space-y-4">{children}</main>
    </div>
  );
}

/** Opens a test account made on another device, from its secret key. */
function ImportTestAccount() {
  const { connect, busy } = useWallet();
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  const [err, setErr] = useState("");
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="link-u mt-4 block w-full text-sm text-fog hover:text-white">
        Opened Hushfold on another device? Use that test account here
      </button>
    );
  return (
    <div className="mt-4 space-y-2 text-left">
      <label className="block text-sm text-fog" htmlFor="import-secret">The test account&apos;s secret key, from &quot;Open on another device&quot; there</label>
      <input id="import-secret" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="S…" spellCheck={false} className="w-full rounded-md border border-line bg-night px-3 py-2 font-mono text-xs text-white outline-none focus:border-signal" />
      {err && <p className="text-xs text-[#e8a53f]">{err}</p>}
      <Button
        disabled={busy || !secret.trim()}
        onClick={async () => {
          setErr("");
          try {
            const { importTestAccount } = await import("@/lib/signers");
            importTestAccount(secret);
            await connect("test");
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        Open this test account
      </Button>
    </div>
  );
}

function HelpMenu() {
  return (
    <details className="relative">
      <summary
        aria-label="Help and more"
        className="press flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-full border border-line text-sm text-mist hover:border-fog hover:text-white [&::-webkit-details-marker]:hidden"
      >
        ?
      </summary>
      <div className="absolute right-0 z-30 mt-2 w-60 overflow-hidden rounded-2xl border border-line bg-raised p-1 text-left text-sm shadow-xl">
        {[
          ["/docs", "How Hushfold works"],
          ["/auditor", "For businesses: your auditor key"],
          ["/prove", "Check a receipt someone sent you"],
          ["/view", "Open a view key someone gave you"],
          ["/device", "Open this wallet on another device"],
          ["/prove#view-key", "Share a view key with your accountant"],
          ["https://github.com/Shanks-btc/Hushfold#judges-start-here", "Judges start here"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="block rounded-xl px-3 py-2 text-fog hover:bg-white/5 hover:text-white">
            {label}
          </a>
        ))}
      </div>
    </details>
  );
}

function AddressChip({ address, test }: { address: string; test: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(address);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
      title={`${address} (tap to copy)`}
      aria-label="Copy your address"
      className="press max-w-[10rem] truncate rounded-full border border-line px-2.5 py-1 font-mono text-xs text-mist hover:border-signal hover:text-white"
    >
      {copied ? "Address copied" : `${test ? "test " : ""}${short(address, 4)}`}
    </button>
  );
}
