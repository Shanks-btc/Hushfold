import Link from "next/link";
import { HeroTicket } from "@/components/ticket";

export default function Landing() {
  return (
    <>
      <section className="grid items-center gap-12 py-10 md:grid-cols-[1.1fr_1fr] md:py-16">
        <div>
          <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight text-white sm:text-5xl">
            Get paid on Stellar.
            <br />
            Keep the amount to yourself.
          </h1>
          <p className="mt-5 max-w-[34rem] text-lg text-fog">
            Every Stellar balance is public, so every client can see what you earn. Private Inbox lands USDC, EURC or XLM in a confidential balance
            that only you, and the auditor you choose, can read.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/app" className="rounded-md bg-signal px-5 py-2.5 font-medium text-night hover:bg-[#8AA3FF]">
              Open the app
            </Link>
            <Link href="/how" className="rounded-md border border-line px-5 py-2.5 font-medium text-fog hover:border-signal hover:text-white">
              How it works
            </Link>
          </div>
          <p className="mt-6 text-sm text-mist">Live on Stellar testnet. No wallet extension needed to try it: the app can create a test account for you.</p>
        </div>
        <HeroTicket />
      </section>

      <section className="py-12">
        <h2 className="max-w-2xl text-2xl font-semibold text-white">What the chain sees</h2>
        <p className="mt-2 max-w-2xl text-fog">The same 1,500 USDC invoice, paid two ways. On the left, a normal Stellar payment. On the right, paid from a hidden balance through Private Inbox.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <ChainView
            title="A normal payment"
            rows={[
              ["From", "GBCL…XUVL"],
              ["To", "GD3Z…GETU, the studio"],
              ["Amount", "1,500.00 USDC"],
              ["Studio balance after", "12,480.00 USDC"],
            ]}
            caption="Anyone with an explorer can read every line, and every payment the studio has ever received."
          />
          <ChainView
            title="Through Private Inbox"
            rows={[
              ["From", "GBCL…XUVL"],
              ["To", "the shared pool"],
              ["Amount", null],
              ["Studio balance after", null],
            ]}
            caption="The pool pays the studio with a confidential transfer. The invoice, the studio and both amounts never appear on chain."
            sealed
          />
        </div>
      </section>

      <section className="py-12">
        <h2 className="text-2xl font-semibold text-white">Three ways money arrives</h2>
        <div className="mt-8 grid gap-8 md:grid-cols-3">
          <Way
            route={["Stellar wallet", "Inbox", "Hidden balance"]}
            title="From any Stellar account"
            text="Pay an address or an invoice in USDC, EURC or XLM. The inbox deposits it into the recipient's confidential balance in the same transaction. Fee: 0.25%."
          />
          <Way
            route={["Other chain", "Circle CCTP", "Inbox"]}
            title="From another chain"
            text="USDC burned on another chain with Circle's CCTP is minted on Stellar and deposited by the same inbox. Tested from Arc testnet."
          />
          <Way
            route={["Payer", "Inbox holds it", "Recipient joins"]}
            title="Before they sign up"
            text="Pay someone who has never used the app. The inbox holds it; once they register they move it in, or take it as plain USDC."
          />
        </div>
      </section>

      <section className="grid gap-10 py-12 md:grid-cols-2">
        <div>
          <h2 className="text-2xl font-semibold text-white">Prove one payment, show nothing else</h2>
          <p className="mt-3 text-fog">
            A client or a tax office sends you a request code. You answer with a receipt that proves the amount of one payment to them alone. Your
            balance and your other payments stay sealed. They need no account to check it.
          </p>
          <div className="mt-6 max-w-sm rounded-md bg-paper p-4 text-sm text-ink">
            <div className="flex justify-between">
              <span className="font-medium">Receipt verified</span>
              <span className="font-mono text-xs text-ink/60">tx 6aa4…7410</span>
            </div>
            <p className="mt-2">
              <span className="font-mono">GAWS…7HEY</span> sent <span className="num font-mono font-medium">0.5 USDC</span> to{" "}
              <span className="font-mono">GD3Z…GETU</span>.
            </p>
          </div>
        </div>
        <div>
          <h2 className="text-2xl font-semibold text-white">Your auditor, your key</h2>
          <p className="mt-3 text-fog">
            Each business registers its own auditor key and picks it when it signs up. Its accountant reads its payments with that key. The
            operator, other businesses and the public cannot.
          </p>
          <div className="mt-6 max-w-sm rounded-md border border-line bg-surface p-4 text-sm">
            <div className="flex justify-between text-fog">
              <span>Business key</span>
              <span className="text-white">10 of 10 transfers readable</span>
            </div>
            <div className="mt-2 flex justify-between text-fog">
              <span>Any other key</span>
              <span className="text-white">0 of 10</span>
            </div>
          </div>
        </div>
      </section>

      <section className="py-12">
        <h2 className="text-2xl font-semibold text-white">What is built, and what is not yet</h2>
        <div className="mt-6 grid gap-8 md:grid-cols-2">
          <ul className="space-y-3 text-fog">
            <li>One inbox contract per asset, with 30 tests including front-running, forged messages and replay.</li>
            <li>Every flow on this site run end to end in a browser against Stellar testnet, with the proofs made in the browser.</li>
            <li>Built on OpenZeppelin Confidential Tokens and Circle CCTP V2.</li>
          </ul>
          <ul className="space-y-3 text-fog">
            <li>Not audited. Testnet only.</li>
            <li>
              The on-chain verifier supports only the non-zero-knowledge proof flavour today. A fully zero-knowledge rail is the planned next step.
            </li>
            <li>
              The pool operator knows which business each invoice belongs to.{" "}
              <Link href="/how" className="text-signal hover:underline">
                Read the full limits
              </Link>
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}

function ChainView({ title, rows, caption, sealed }: { title: string; rows: [string, string | null][]; caption: string; sealed?: boolean }) {
  return (
    <div className={`rounded-lg border p-5 ${sealed ? "border-signal/50 bg-surface" : "border-line bg-night"}`}>
      <h3 className="font-medium text-white">{title}</h3>
      <dl className="mt-4 divide-y divide-line font-mono text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 py-2">
            <dt className="font-sans text-mist">{k}</dt>
            <dd className="text-right text-white">{v ?? <span className="seal-bar w-[6.5em]" aria-label="hidden" />}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-sm text-mist">{caption}</p>
    </div>
  );
}

function Way({ route, title, text }: { route: string[]; title: string; text: string }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-fog" aria-label={route.join(", then ")}>
        {route.map((r, i) => (
          <span key={r} className="flex items-center gap-1.5">
            <span className="rounded border border-line px-2 py-1">{r}</span>
            {i < route.length - 1 && (
              <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden className="text-signal">
                <path d="M0 4h15m-3-3 3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            )}
          </span>
        ))}
      </div>
      <h3 className="mt-4 font-medium text-white">{title}</h3>
      <p className="mt-2 text-fog">{text}</p>
    </div>
  );
}
