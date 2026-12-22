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
    <TicketFrame
      stub={
        <>
          <span className="font-medium">Confidential {code} balance</span>
          <span className="font-mono text-xs text-ink/60" title={address}>
            {short(address, 6)}
          </span>
        </>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>
            On chain this balance is a commitment. Readable here and by auditor {auditorId ?? "(none yet)"}.
          </span>
          <button
            type="button"
            onClick={onToggle}
            aria-pressed={reveal}
            className="rounded border border-ink/20 px-2.5 py-1 text-xs font-medium text-ink hover:border-ink/50"
          >
            {reveal ? "Hide amounts" : "Show amounts"}
          </button>
        </div>
      }
    >
      <div className="grid gap-5 sm:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="text-sm text-ink/60">Spendable</div>
          <div className="mt-1">
            <Amount units={spendable} code={code} reveal={reveal} size="big" />
          </div>
        </div>
        <div>
          <div className="text-sm text-ink/60">Received, not yet spendable</div>
          <div className="mt-2 text-lg">
            <Amount units={receiving} code={code} reveal={reveal} />
          </div>
          {action && <div className="mt-3">{action}</div>}
        </div>
      </div>
    </TicketFrame>
  );
}

/**
 * Landing-page ticket: a real testnet invoice payment. The payer paid it from
 * a hidden balance; the pool paid the business by confidential transfer. The
 * amount is printed, then sealed, the way the payee and then the chain see it.
 */
const EXPLORER_TX = "https://stellar.expert/explorer/testnet/tx/";
export function HeroTicket() {
  return (
    <div className="relative mx-auto w-full max-w-md">
      <TicketFrame
        stub={
          <>
            <span className="font-medium">Invoice 4c4f71b7</span>
            <a className="font-mono text-xs text-ink/60 underline-offset-2 hover:underline" href={`${EXPLORER_TX}dabd3a2427eae3ddc055fd38ceffc1f1d71db45b0fde66bc8165bcc05ba25b09`} target="_blank" rel="noreferrer">
              paid, USDC
            </a>
          </>
        }
        footer={
          <div className="flex items-center justify-between gap-3">
            <span>Paid out to the business by confidential transfer</span>
            <a className="whitespace-nowrap font-mono text-xs text-ink/70 underline-offset-2 hover:underline" href={`${EXPLORER_TX}286b6fd40c355fb539b0d14234ec1f95fbd75044cccd7273654ec3b35599d620`} target="_blank" rel="noreferrer">
              testnet tx
            </a>
          </div>
        }
      >
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-ink/60">From</dt>
          <dd className="font-mono">GAWS…7HEY</dd>
          <dt className="text-ink/60">For</dt>
          <dd>Translation, 2 pages</dd>
          <dt className="text-ink/60">To</dt>
          <dd>
            <span className="seal-bar w-[7.5em]" aria-label="recipient hidden" />
          </dd>
        </dl>
        <div className="mt-5 text-sm text-ink/60">Amount</div>
        <div className="relative mt-1 h-12 text-4xl leading-[3rem]">
          <span className="figure-animate num absolute inset-0 font-mono font-medium">
            0.399 <span className="text-lg text-ink/50">USDC</span>
          </span>
          <span className="seal-animate absolute inset-0" aria-label="amount hidden on chain">
            <span className="seal-bar w-[4.6em] !h-[0.62em]" /> <span className="font-mono text-lg text-ink/50">USDC</span>
          </span>
        </div>
      </TicketFrame>
      <p className="mt-3 text-center text-sm text-mist">A real testnet invoice: what the business sees, then what the chain keeps.</p>
    </div>
  );
}
