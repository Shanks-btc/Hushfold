"use client";

import { useState, type ReactNode } from "react";
import { EXPLORER } from "@/lib/config";
import { short } from "@/lib/format";

export function Card({ title, subtitle, children, right }: { title?: string; subtitle?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5 transition-colors duration-300 hover:border-[#3a3c43] sm:p-6">
      {(title || right) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-prose">
            {title && <h2 className="text-lg font-semibold text-white">{title}</h2>}
            {subtitle && <p className="mt-1 text-sm text-mist">{subtitle}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({
  children,
  onClick,
  disabled,
  kind = "primary",
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  kind?: "primary" | "secondary" | "ghost";
  type?: "button" | "submit";
}) {
  const styles = {
    primary: "bg-signal text-night hover:bg-[#F2B657]",
    secondary: "border border-line text-fog hover:border-signal hover:text-white",
    ghost: "text-mist hover:text-white",
  }[kind];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`press rounded-md px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${styles}`}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  hint,
  mono,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: ReactNode;
  mono?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-sm text-fog">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        className={`mt-1.5 w-full rounded-md border border-line bg-night px-3 py-2 text-sm text-white placeholder:text-seal/60 outline-none focus:border-signal ${mono ? "font-mono" : ""}`}
      />
      {hint && <span className="mt-1.5 block text-xs text-mist">{hint}</span>}
    </label>
  );
}

export function Copy({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
      className="shrink-0 rounded border border-line px-2 py-0.5 text-xs text-fog hover:border-signal"
    >
      {done ? "Copied" : (label ?? "Copy")}
    </button>
  );
}

export function TxLink({ hash }: { hash: string }) {
  return (
    <a className="font-mono text-xs text-signal underline-offset-2 hover:underline" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
      {short(hash, 6)}
    </a>
  );
}

export function AddrLink({ address }: { address: string }) {
  const kind = address.startsWith("C") ? "contract" : "account";
  return (
    <a className="font-mono text-xs text-fog underline-offset-2 hover:underline" href={`${EXPLORER}/${kind}/${address}`} target="_blank" rel="noreferrer" title={address}>
      {short(address, 5)}
    </a>
  );
}

export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" | "ok" }) {
  const c = {
    info: "border-line bg-night/60 text-fog",
    warn: "border-warn/40 bg-warn/10 text-[#F3C2AE]",
    ok: "border-ok/40 bg-ok/10 text-[#C6E8D2]",
  }[tone];
  return <div className={`rounded-md border px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-md border border-line bg-night p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded px-3 py-1.5 text-sm transition-colors duration-200 ${value === o.value ? "bg-raised font-medium text-white" : "text-mist hover:text-white"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** An amount that stays sealed until the viewer asks to see it. */
export function Amount({ units, code, reveal, size = "base" }: { units: string; code: string; reveal: boolean; size?: "base" | "big" }) {
  const big = size === "big";
  return reveal ? (
    <span key="shown" className={`anim-unseal inline-block num font-mono ${big ? "text-4xl font-light tracking-tight text-signal sm:text-5xl" : "text-white"}`}>
      {units} <span className={big ? "text-base text-mist" : "text-mist"}>{code}</span>
    </span>
  ) : (
    <span key="sealed" className={`anim-unseal inline-block ${big ? "text-3xl sm:text-4xl" : ""}`} aria-label={`${code} amount hidden`}>
      <span className="seal-bar" style={big ? { width: "4.6em", height: "0.62em" } : { width: "4em" }} /> <span className={`font-mono ${big ? "text-base text-mist" : "text-mist"}`}>{code}</span>
    </span>
  );
}
