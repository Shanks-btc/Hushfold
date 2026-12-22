"use client";

import { useState, type ReactNode } from "react";
import { EXPLORER } from "@/lib/config";
import { short } from "@/lib/format";

export function Card({ title, subtitle, children, right }: { title?: string; subtitle?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_0_rgba(0,0,0,0.03)]">
      {(title || right) && (
        <div className="mb-3 flex items-start justify-between gap-4">
          <div>
            {title && <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-neutral-500">{subtitle}</p>}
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
    primary: "bg-ink text-white hover:bg-neutral-800",
    secondary: "border border-line bg-white hover:bg-neutral-50",
    ghost: "text-neutral-600 hover:text-ink",
  }[kind];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-xl px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${styles}`}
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
      <span className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        className={`mt-1 w-full rounded-xl border border-line bg-paper/60 px-3 py-2 text-sm outline-none focus:border-ink ${mono ? "font-mono" : ""}`}
      />
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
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
      className="rounded-lg border border-line px-2 py-0.5 text-xs text-neutral-600 hover:bg-neutral-50"
    >
      {done ? "Copied" : (label ?? "Copy")}
    </button>
  );
}

export function TxLink({ hash }: { hash: string }) {
  return (
    <a className="font-mono text-xs text-accent underline-offset-2 hover:underline" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
      {short(hash, 6)}
    </a>
  );
}

export function AddrLink({ address }: { address: string }) {
  const kind = address.startsWith("C") ? "contract" : "account";
  return (
    <a className="font-mono text-xs underline-offset-2 hover:underline" href={`${EXPLORER}/${kind}/${address}`} target="_blank" rel="noreferrer" title={address}>
      {short(address, 5)}
    </a>
  );
}

export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" | "ok" }) {
  const c = { info: "border-line bg-paper text-neutral-700", warn: "border-amber-200 bg-amber-50 text-amber-900", ok: "border-green-200 bg-green-50 text-green-900" }[tone];
  return <div className={`rounded-xl border px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-paper p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-3 py-1.5 text-sm ${value === o.value ? "bg-white font-medium shadow-sm" : "text-neutral-600"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
