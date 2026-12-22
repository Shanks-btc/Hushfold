import Link from "next/link";
import { HeroTicket } from "@/components/ticket";
import measured from "@/lib/measured.json";

const TX = "https://stellar.expert/explorer/testnet/tx/";

const REPO = "https://github.com/Shanks-btc/Hushfold";
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export default function Landing() {
  const proof = measured.proof;
  const bench = measured.bench?.summary;
  const acc = proof?.accounts;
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
            <a href="#how" className="rounded-md border border-line px-5 py-2.5 font-medium text-fog hover:border-signal hover:text-white">
              How it works
            </a>
            <a href="#judges" className="rounded-md px-3 py-2.5 font-medium text-fog hover:text-white">
              Judges start here
            </a>
          </div>
          <p className="mt-6 text-sm text-mist">Live on Stellar testnet. No wallet extension needed to try it: the app can create a test account for you.</p>
        </div>
        <HeroTicket />
      </section>

      <section id="problem" className="scroll-mt-20 py-12">
        <h2 className="max-w-2xl text-2xl font-semibold text-white">A Stellar address is a public bank statement</h2>
        <div className="mt-6 grid gap-10 md:grid-cols-[1.1fr_1fr]">
          <div className="space-y-4 text-fog">
            <p>
              Anyone who has your address can open it on an explorer, with no account and no permission, and read your balance, every payment
              you received, who sent it and when.
            </p>
            <p>
              For a freelancer paid in USDC, that means each client can see what the others pay. For a small business, its suppliers, customers
              and competitors can read its revenue and its bills.
            </p>
            <p>
              The fix cannot be to hide everything either: an accountant, a tax office or a client asking for proof of payment must still be able
              to check what they are owed.
            </p>
          </div>
          <div className="rounded-lg border border-line bg-night p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-medium text-white">What anyone can see, today</h3>
              <a
                className="font-mono text-xs text-signal hover:underline"
                href="https://stellar.expert/explorer/testnet/account/GD7BBVPP74ONCPYXCDZFII4TGVSE7K34ZBK5FNAYH3R447RYXQDJTP7E"
                target="_blank"
                rel="noreferrer"
              >
                open it
              </a>
            </div>
            <p className="mt-2 text-sm text-mist">The test account we used on this site, on StellarExpert. No sign-in needed.</p>
            <dl className="mt-4 divide-y divide-line text-sm">
              {[
                ["Balances", "shown, with a value in USD"],
                ["Payments", "counted, and each one opens"],
                ["Balance over time", "drawn as a chart"],
                ["Its Hushfold balance", null],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2">
                  <dt className="text-mist">{k}</dt>
                  <dd className="text-right text-white">{v ?? <span className="seal-bar w-[6.5em]" aria-label="not shown" />}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          <Source
            quote="payroll, institutional settlement, everyday payments — require transaction privacy."
            who="Stellar developer docs, Privacy"
            href="https://developers.stellar.org/docs/build/apps/privacy"
          />
          <Source
            quote="Payroll, supplier payment, and internal treasury finance all demand confidential financial transactions."
            who="Stellar Development Foundation blog"
            href="https://stellar.org/blog/developers/financial-privacy"
          />
          <Source
            quote="I'd love to see more projects emerge in this lane."
            who="Stellar developer meeting, 23 July 2026, on private payments for businesses"
            href="https://developers.stellar.org/meetings/2026/07/23"
          />
        </div>
      </section>

      <section id="how" className="scroll-mt-20 py-12">
        <h2 className="text-2xl font-semibold text-white">How it works</h2>
        <p className="mt-2 max-w-2xl text-fog">
          Hushfold is one contract per asset, the inbox, in front of an OpenZeppelin confidential token. The payer needs nothing new: any Stellar
          wallet, or USDC on another chain.
        </p>
        <ol className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {[
            ["Share your address or an invoice", "Give a client your Stellar address, or an invoice id that does not name you.", "Your address, if you share it"],
            ["They pay as usual", "From any Stellar wallet in USDC, EURC or XLM, or by burning USDC on another chain with Circle CCTP.", "The amount paid in"],
            ["The inbox seals it", "In the same transaction, the inbox deposits it into your confidential balance. Not signed up yet? It holds it for you.", "Your balance, from here on"],
            ["Use it, prove what you must", "Send privately, withdraw, give one person a receipt for one payment, or let your accountant read your books with your auditor key.", "Every amount you send"],
          ].map(([title, text, hidden], i) => (
            <li key={title} className="rounded-lg border border-line bg-night p-5">
              <div className="num font-mono text-sm text-signal">{i + 1}</div>
              <h3 className="mt-2 font-medium text-white">{title}</h3>
              <p className="mt-2 text-sm text-fog">{text}</p>
              <p className="mt-3 text-xs text-mist">{i < 2 ? `Public: ${hidden.toLowerCase()}` : `Hidden: ${hidden.toLowerCase()}`}</p>
            </li>
          ))}
        </ol>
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
            text="Pay someone who has never used the app. The inbox holds it; once they register they move it in, or take it as plain tokens."
          />
        </div>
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
            tx="0cdc94a778f84109ed144b2e79b101080bf0dfc50efc6b9f5f6a714d8e617c7f"
            rows={[
              ["From", acc ? short(acc.payer) : "payer"],
              ["To", "the shared pool"],
              ["Amount", null],
              ["Invoice and business", null],
            ]}
            caption="The chain shows one account paying the pool. The pool then paid the business by confidential transfer. No amount, invoice or business appears in either transaction."
            sealed
          />
        </div>
      </section>

      <section id="who" className="scroll-mt-20 py-12">
        <h2 className="text-2xl font-semibold text-white">Who it is for</h2>
        <div className="mt-8 grid gap-8 md:grid-cols-3">
          <div>
            <h3 className="font-medium text-white">Freelancers and contractors</h3>
            <p className="mt-2 text-fog">Paid in USDC or EURC by several clients. Each client pays one address and none of them can see the others&apos; rates.</p>
          </div>
          <div>
            <h3 className="font-medium text-white">Small businesses</h3>
            <p className="mt-2 text-fog">Send out invoices that do not name the business on chain, and pay suppliers from a balance competitors cannot read.</p>
          </div>
          <div>
            <h3 className="font-medium text-white">Their accountant, and anyone owed proof</h3>
            <p className="mt-2 text-fog">The accountant reads the books with the business&apos;s own auditor key. A client or tax office gets a receipt for one payment, checked without an account.</p>
          </div>
        </div>
      </section>

      {proof && (
        <section id="proof" className="scroll-mt-20 py-12">
          <h2 className="text-2xl font-semibold text-white">Every flow, run on the deployed contracts</h2>
          <p className="mt-2 max-w-2xl text-fog">
            A script made fresh testnet accounts and ran each flow against the live {proof.asset} inbox on {proof.ranAt.slice(0, 10)}.{" "}
            {proof.steps.filter((x) => x.ok).length} of {proof.steps.length} steps passed. Open any of them on the explorer.
          </p>
          <ol className="mt-6 divide-y divide-line border-y border-line">
            {proof.steps.map((x, i) => (
              <li key={x.step} className="grid gap-1 py-3 sm:grid-cols-[2rem_1fr_auto] sm:items-baseline sm:gap-4">
                <span className="num font-mono text-sm text-mist">{i + 1}</span>
                <div>
                  <div className="text-white">{x.step}</div>
                  <div className="text-sm text-mist">{x.result.replace(/\s*\((held by )?tx [0-9a-f]{64}\)/g, "").replace(/\s*\(tx [0-9a-f]{64}\)/g, "")}</div>
                </div>
                {x.tx && (
                  <a className="font-mono text-xs text-signal hover:underline" href={`${TX}${x.tx}`} target="_blank" rel="noreferrer">
                    tx {x.tx.slice(0, 8)}
                  </a>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="py-12">
        <h2 className="text-2xl font-semibold text-white">Measured, not claimed</h2>
        <p className="mt-2 max-w-2xl text-fog">
          {bench ? `${bench.payments} real confidential ${bench.asset} payments on testnet, random amounts. For each one we scanned everything the network stores about the transaction for the amount.` : ""}
        </p>
        {bench && (
          <dl className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            <Stat value={`${bench.amountFoundInTx} of ${bench.payments}`} label="payments where the amount appears anywhere in the transaction" />
            <Stat value={`${bench.recipientDecryptsExactly} of ${bench.payments}`} label="decrypted to the exact amount by the recipient" />
            <Stat value={`${bench.auditorKeyDecrypts} of ${bench.payments}`} label="readable with the business's own auditor key" />
            <Stat value={`${bench.randomKeyDecrypts} of ${bench.payments}`} label="readable with any other key" />
            <Stat value={`${bench.medianProveSeconds} s`} label="middle time to make the proof" />
            <Stat value={`${(bench.medianFeeStroops / 1e7).toFixed(4)} XLM`} label="middle network fee per payment on testnet" />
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
              <a className="font-mono text-xs text-ink/60 hover:underline" href={`${TX}c27adefd6352bb13686adcdffcec3e371ccf4a79fe5d35cbb25d3ddad7fd0db0`} target="_blank" rel="noreferrer">
                tx c27adefd
              </a>
            </div>
            <p className="mt-2">
              <span className="font-mono">{acc ? short(acc.payer) : "payer"}</span> sent <span className="num font-mono font-medium">1.2345678 XLM</span> to{" "}
              <span className="font-mono">{acc ? short(acc.business) : "business"}</span>.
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
              <span className="text-white">{bench ? `${bench.auditorKeyDecrypts} of ${bench.payments} payments readable` : ""}</span>
            </div>
            <div className="mt-2 flex justify-between text-fog">
              <span>Any other key</span>
              <span className="text-white">{bench ? `${bench.randomKeyDecrypts} of ${bench.payments}` : ""}</span>
            </div>
          </div>
        </div>
      </section>

      <section id="stellar" className="scroll-mt-20 py-12">
        <h2 className="text-2xl font-semibold text-white">What it uses from Stellar</h2>
        <dl className="mt-6 grid gap-x-8 gap-y-5 md:grid-cols-2">
          {[
            ["Soroban contracts", "One inbox per asset: pay, hold, claim, invoices and the cross-chain relay."],
            ["Stellar Asset Contracts", "USDC, EURC and native XLM, moved by the inbox through the token interface."],
            ["Contract authorisation", "The payer signs once; the inbox then deposits into the confidential token itself, in the same transaction."],
            ["OpenZeppelin Confidential Tokens", "Encrypted balances, proofs checked on chain, and an encrypted copy of each transfer for each side's auditor."],
            ["Circle CCTP V2 on Stellar", "Circle's forwarder mints to the inbox; the transmitter tells it whether someone minted first."],
            ["Soroban crypto host functions", "keccak256 and secp256k1 recovery: the inbox checks Circle's attester signatures itself."],
            ["Contract events", "Wallets rebuild confidential balances, and the pool service finds invoice payments, from events."],
            ["SEP-53 message signing", "Confidential keys come from the wallet's signature; notes to the pool service are signed the same way."],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="font-medium text-white">{k}</dt>
              <dd className="mt-1 text-sm text-fog">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="py-12">
        <h2 className="text-2xl font-semibold text-white">What is built, and what is not yet</h2>
        <div className="mt-6 grid gap-8 md:grid-cols-2">
          <ul className="space-y-3 text-fog">
            <li>One inbox contract per asset for USDC, EURC and XLM, with 30 tests, 20 of which check that something is refused.</li>
            <li>This site: register, pay, send privately, withdraw, receipts and auditors, with every proof made in your browser.</li>
            <li>One command re-checks the deployed code and every result on this page against the chain.</li>
            <li>Built on OpenZeppelin Confidential Tokens and Circle CCTP V2.</li>
          </ul>
          <ul className="space-y-3 text-fog">
            <li>Not audited. Testnet only.</li>
            <li>The on-chain verifier supports only the non-zero-knowledge proof flavour today. A fully zero-knowledge rail is the planned next step.</li>
            <li>Invoices are not on this site yet: the service that pays them runs separately.</li>
            <li>The pool operator knows which business each invoice belongs to.</li>
          </ul>
        </div>
      </section>

      <section id="judges" className="scroll-mt-20 py-12">
        <h2 className="text-2xl font-semibold text-white">Judges start here</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <JudgeStep n="1 minute" title="Open the proof" text="Every flow above links to its transaction. Open any on the explorer." href="#proof" link="Go to the proof" />
          <JudgeStep n="3 minutes" title="Try it yourself" text='Open the app, press "Use a test account", pick XLM, register, pay, send privately.' href="/app" link="Open the app" />
          <JudgeStep n="3 minutes" title="Check every claim" text="One command checks the deployed code and every result against the chain." href={`${REPO}#judges-start-here`} link="Read the guide" />
        </div>
        <div className="mt-6 max-w-2xl rounded-md border border-line bg-night p-4">
          <pre className="overflow-x-auto font-mono text-sm text-white">
            git clone {REPO}{"\n"}cd Hushfold/operator &amp;&amp; npm install &amp;&amp; npm run verify
          </pre>
        </div>
        <p className="mt-6 text-sm text-mist">
          Code, tests and every result file:{" "}
          <a className="text-signal hover:underline" href={REPO} target="_blank" rel="noreferrer">
            github.com/Shanks-btc/Hushfold
          </a>
        </p>
      </section>
    </>
  );
}

function Source({ quote, who, href }: { quote: string; who: string; href: string }) {
  return (
    <figure className="border-l-2 border-line pl-4">
      <blockquote className="text-white">&ldquo;{quote}&rdquo;</blockquote>
      <figcaption className="mt-2 text-sm text-mist">
        <a className="hover:text-signal hover:underline" href={href} target="_blank" rel="noreferrer">
          {who}
        </a>
      </figcaption>
    </figure>
  );
}

function JudgeStep({ n, title, text, href, link }: { n: string; title: string; text: string; href: string; link: string }) {
  return (
    <div className="rounded-lg border border-line bg-night p-5">
      <div className="text-xs text-mist">{n}</div>
      <h3 className="mt-1 font-medium text-white">{title}</h3>
      <p className="mt-2 text-sm text-fog">{text}</p>
      <a href={href} className="mt-3 inline-block text-sm text-signal hover:underline">
        {link}
      </a>
    </div>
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
