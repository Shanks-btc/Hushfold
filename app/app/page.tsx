import Link from "next/link";
import { HeroTicket } from "@/components/ticket";
import measured from "@/lib/measured.json";

const TX = "https://stellar.expert/explorer/testnet/tx/";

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
            Every Stellar balance is public, so every client can see what you earn. Hushfold lands USDC, EURC or XLM in a confidential balance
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
        <p className="mt-2 max-w-2xl text-fog">Two real testnet payments, read straight from the ledger. Open either one on the explorer.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <ChainView
            title="Paying an account directly"
            tx="42a7f6fdce1c6bf9c242f10b58e23074d8121896bea5d143218ec04f34b8ee56"
            rows={[
              ["From", "GBCL…XUVL"],
              ["To", "GD3Z…GETU"],
              ["Amount", "0.1 USDC"],
              ["Their balance", null],
            ]}
            caption="The payment itself is public, like any Stellar payment. The recipient's balance, and everything they do with it next, is not."
          />
          <ChainView
            title="Paying an invoice from a hidden balance"
            tx="dabd3a2427eae3ddc055fd38ceffc1f1d71db45b0fde66bc8165bcc05ba25b09"
            rows={[
              ["From", "GAWS…7HEY"],
              ["To", "the shared pool"],
              ["Amount", null],
              ["Invoice and business", null],
            ]}
            caption="The chain shows one account paying the pool. The pool then paid the business by confidential transfer. No amount, invoice or business appears in either transaction."
            sealed
          />
        </div>
      </section>

      <section className="py-12">
        <h2 className="text-2xl font-semibold text-white">Measured, not claimed</h2>
        <p className="mt-2 max-w-2xl text-fog">
          {measured.bench ? `${measured.bench.summary.payments} real confidential ${measured.bench.summary.asset} payments on testnet, random amounts. For each one we scanned everything the network stores about the transaction for the amount.` : ""}
        </p>
        {measured.bench && (
          <dl className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            <Stat value={`${measured.bench.summary.amountFoundInTx} of ${measured.bench.summary.payments}`} label="payments where the amount appears anywhere in the transaction" />
            <Stat value={`${measured.bench.summary.recipientDecryptsExactly} of ${measured.bench.summary.payments}`} label="decrypted to the exact amount by the recipient" />
            <Stat value={`${measured.bench.summary.auditorKeyDecrypts} of ${measured.bench.summary.payments}`} label="readable with the business's own auditor key" />
            <Stat value={`${measured.bench.summary.randomKeyDecrypts} of ${measured.bench.summary.payments}`} label="readable with any other key" />
            <Stat value={`${measured.bench.summary.medianProveSeconds} s`} label="median time to make the proof" />
            <Stat value={`${(measured.bench.summary.medianFeeStroops / 1e7).toFixed(4)} XLM`} label="median network fee per payment on testnet" />
          </dl>
        )}
      </section>

      <section className="py-12">
        <h2 className="text-2xl font-semibold text-white">We attacked it first</h2>
        <p className="mt-2 max-w-2xl text-fog">
          Every attack below was run for real against the testnet contracts and the pool service. {measured.attacks.filter((a) => a.refused).length} of{" "}
          {measured.attacks.length} were refused.
        </p>
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {measured.attacks.map((a) => (
            <li key={a.attack} className="grid gap-1 py-3 sm:grid-cols-[1fr_auto] sm:items-baseline sm:gap-6">
              <div>
                <div className="text-white">{a.attack}</div>
                <div className="text-sm text-mist">{a.how}</div>
              </div>
              <div className="text-sm">
                <span className={a.refused ? "text-ok" : "text-warn"}>{a.refused ? (a.attack.startsWith("Front-run") ? "Recovered" : "Refused") : "Not refused"}</span>
                {a.tx && (
                  <a className="ml-3 font-mono text-xs text-signal hover:underline" href={`${TX}${a.tx}`} target="_blank" rel="noreferrer">
                    tx {a.tx.slice(0, 8)}
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-8 max-w-2xl rounded-md border border-line bg-night p-4">
          <div className="text-sm text-fog">Check every result against the chain yourself:</div>
          <pre className="mt-2 overflow-x-auto font-mono text-sm text-white">
            git clone &lt;repo&gt; &amp;&amp; cd hushfold/operator{"\n"}npm install &amp;&amp; npm run verify
          </pre>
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
              <span className="text-white">{measured.bench ? `${measured.bench.summary.auditorKeyDecrypts} of ${measured.bench.summary.payments} payments readable` : ""}</span>
            </div>
            <div className="mt-2 flex justify-between text-fog">
              <span>Any other key</span>
              <span className="text-white">{measured.bench ? `${measured.bench.summary.randomKeyDecrypts} of ${measured.bench.summary.payments}` : ""}</span>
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
            <li>One command re-checks the deployed code and every result above against the chain.</li>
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

function ChainView({ title, tx, rows, caption, sealed }: { title: string; tx: string; rows: [string, string | null][]; caption: string; sealed?: boolean }) {
  return (
    <div className={`rounded-lg border p-5 ${sealed ? "border-signal/50 bg-surface" : "border-line bg-night"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium text-white">{title}</h3>
        <a className="font-mono text-xs text-signal hover:underline" href={`${TX}${tx}`} target="_blank" rel="noreferrer">
          tx {tx.slice(0, 8)}
        </a>
      </div>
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

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="border-l-2 border-signal pl-4">
      <dt className="sr-only">{label}</dt>
      <dd className="num text-3xl font-semibold text-white">{value}</dd>
      <dd className="mt-1 text-sm text-mist">{label}</dd>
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
