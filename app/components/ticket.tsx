"use client";

import type { ReactNode } from "react";
import { short } from "@/lib/format";
import { Amount } from "./ui";

/**
 * The paper object the product produces: a payment ticket. Its amount is
 * printed when you are allowed to see it and sealed when the chain is
 * looking.
 */
export function TicketFrame({ stub, children, footer }: { stub: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg bg-paper text-ink shadow-[0_24px_60px_-30px_rgba(0,0,0,0.6)]">
      <div className="flex items-center justify-between gap-3 px-5 pt-4 text-sm sm:px-6">{stub}</div>
      <div className="px-5 pb-5 pt-3 sm:px-6">{children}</div>
      {footer && (
        <>
          <div className="perforated" aria-hidden />
          <div className="px-5 pb-4 pt-2 text-sm text-ink/70 sm:px-6">{footer}</div>
        </>
      )}
    </div>
  );
}

export function BalanceTicket({
  code,
  address,
  spendable,
  receiving,
  auditorId,
  reveal,
  onToggle,
  action,
}: {
  code: string;
  address: string;
  spendable: string;
  receiving: string;
  auditorId: number | null;
  reveal: boolean;
  onToggle: () => void;
  action?: ReactNode;
}) {
  return (
    <section className="glass rounded-[28px] p-6 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-fog">{code}, confidential</span>
        <span className="font-mono text-xs text-mist" title={address}>
          {short(address, 6)}
        </span>
      </div>
      <div className="mt-6 text-sm text-mist">Spendable</div>
      <div className="mt-2 min-h-[3.5rem]">
        <Amount units={spendable} code={code} reveal={reveal} size="big" />
      </div>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-white/5 pt-5">
        <div>
          <div className="text-sm text-mist">Received, not yet spendable</div>
          <div className="mt-1">
            <Amount units={receiving} code={code} reveal={reveal} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          {action}
          <button
            type="button"
            onClick={onToggle}
            aria-pressed={reveal}
            className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:border-white/40"
          >
            {reveal ? "Hide amounts" : "Show amounts"}
          </button>
        </div>
      </div>
      <p className="mt-4 text-xs text-mist">Sealed on chain. Readable here and by auditor {auditorId ?? "(none yet)"}.</p>
    </section>
  );
}
