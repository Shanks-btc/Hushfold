"use client";

import { useState, type ReactNode } from "react";

const TX = "https://stellar.expert/explorer/testnet/tx/";

function Sealed({ w = "6em", className = "" }: { w?: string; className?: string }) {
  return <span className={`seal-bar ${className}`} style={{ width: w }} aria-label="hidden" />;
}

function ViewSwitch({ chain, setChain }: { chain: boolean; setChain: (v: boolean) => void }) {
  return (
    <div className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5 text-xs" role="radiogroup" aria-label="Whose view">
      {[
        ["You", false],
        ["The chain", true],
      ].map(([label, v]) => (
        <button
          key={String(label)}
          type="button"
          role="radio"
          aria-checked={chain === v}
          onClick={() => setChain(v as boolean)}
          className={`rounded-full px-3 py-1 transition-colors ${chain === v ? "bg-paper text-ink" : "text-mist hover:text-white"}`}
        >
          {label as string}
        </button>
      ))}
    </div>
  );
}

/** The hero wallet card: a real testnet account, as its owner and as the chain see it. */
export function HeroWallet() {
  const [chain, setChain] = useState(false);
  const rows: [string, string, string, string][] = [
    ["Received through the inbox", "+2.9925", "949fe9be8a8c99ddca1bb16c7342e91424b49834e315fd2a5a6667b76801a38c", "949fe9be"],
    ["Sent privately", "−1.0000", "a2198fbf5c0aea639b69f357cf5152b98194855ce74666e224367ccc9d502188", "a2198fbf"],
    ["Withdrawn", "−0.5000", "ee234fadec2527738fe5d02d1f4e941fc6d270cfa3dab8ea74ca55e6949dc93f", "ee234fad"],
  ];
  return (
    <div className="glass relative w-full max-w-md rounded-[28px] p-6">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-white">Hushfold</span>
        <a
          className="font-mono text-xs text-mist hover:text-white"
          href="https://stellar.expert/explorer/testnet/account/GD7BBVPP74ONCPYXCDZFII4TGVSE7K34ZBK5FNAYH3R447RYXQDJTP7E"
          target="_blank"
          rel="noreferrer"
        >
          GD7B…TP7E
        </a>
      </div>
      <div className="mt-5 flex items-center justify-between">
        <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-fog">XLM, confidential</span>
        <ViewSwitch chain={chain} setChain={setChain} />
      </div>
      <div className="mt-6 h-16" aria-live="polite">
        {chain ? (
          <div className="flex h-full items-center gap-3">
            <Sealed w="9.5rem" className="!h-10" />
            <span className="font-mono text-sm text-mist">a commitment</span>
          </div>
        ) : (
          <div className="num font-mono text-5xl font-light tracking-tight text-signal">1.4925</div>
        )}
      </div>
      <p className="mt-2 text-xs text-mist">{chain ? "What anyone reading the ledger gets for this balance." : "Decrypted in the owner's browser on hushfold.vercel.app."}</p>
      <ul className="mt-6 divide-y divide-white/5 border-t border-white/5 text-sm">
        {rows.map(([label, amt, tx, s]) => (
          <li key={tx} className="flex items-center justify-between gap-4 py-3">
            <span>
              <span className="block text-white">{label}</span>
              <a className="font-mono text-xs text-mist hover:text-white" href={`${TX}${tx}`} target="_blank" rel="noreferrer">
                tx {s}
              </a>
            </span>
            {chain && label === "Sent privately" ? <Sealed w="4.5em" /> : <span className="num font-mono text-fog">{amt}</span>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-mist">{chain ? "Money coming in from a public balance, and going back out to one, shows its amount. The private send and the balance do not." : "A real testnet account. Open any line on the explorer."}</p>
    </div>
  );
}

/** The big number: one real private payment, as sender and as chain see it. */
export function BigNumber() {
  const [chain, setChain] = useState(false);
  return (
    <div>
      <ViewSwitch chain={chain} setChain={setChain} />
      <div className="mt-8 flex min-h-[7rem] items-end gap-4 sm:min-h-[9rem]" aria-live="polite">
        {chain ? (
          <Sealed w="min(70vw, 34rem)" className="!h-20 sm:!h-28" />
        ) : (
          <span className="num font-mono text-5xl font-light leading-none tracking-tighter text-signal sm:text-7xl">1.2345678</span>
        )}
        <span className="pb-2 font-mono text-sm text-mist">XLM</span>
      </div>
      <p className="mt-6 max-w-xl text-fog">
        {chain
          ? "The same transfer, read from the ledger: sender, recipient and fee are public. The amount is an encrypted commitment, and nobody's balance appears anywhere."
          : "A private send made on testnet with fresh accounts. The sender and the recipient see this number."}{" "}
        <a className="font-mono text-sm text-signal hover:underline" href={`${TX}c27adefd6352bb13686adcdffcec3e371ccf4a79fe5d35cbb25d3ddad7fd0db0`} target="_blank" rel="noreferrer">
          tx c27adefd
        </a>
      </p>
    </div>
  );
}

export function Tabs({ tabs }: { tabs: { label: string; badge: string; body: ReactNode }[] }) {
  const [i, setI] = useState(0);
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map((t, k) => (
          <button
            key={t.label}
            type="button"
            role="tab"
            aria-selected={i === k}
            onClick={() => setI(k)}
            className={`flex items-center gap-3 rounded-full border px-4 py-2 text-sm transition-colors ${i === k ? "border-signal bg-signal/10 text-white" : "border-line text-mist hover:text-white"}`}
          >
            {t.label}
            <span className={`num font-mono text-xs ${i === k ? "text-signal" : "text-mist"}`}>{t.badge}</span>
          </button>
        ))}
      </div>
      <div className="mt-8" role="tabpanel">
        {tabs[i]!.body}
      </div>
    </div>
  );
}
