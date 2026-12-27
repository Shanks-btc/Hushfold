import Link from "next/link";
import { BigNumber, HeroWallet, Tabs } from "@/components/landing";
import { ASSETS } from "@/lib/config";
import measured from "@/lib/measured.json";

const TX = "https://stellar.expert/explorer/testnet/tx/";
const REPO = "https://github.com/Shanks-btc/Hushfold";
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

function Section({ id, step, title, lead, children, className = "" }: { id?: string; step?: string; title: string; lead?: string; children?: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={`scroll-mt-24 border-t border-line py-20 sm:py-28 ${className}`}>
      {step && <p className="mb-4 font-mono text-sm text-signal">{step}</p>}
      <h2 className="max-w-3xl text-3xl font-light tracking-tight text-white sm:text-4xl">{title}</h2>
      {lead && <p className="mt-4 max-w-2xl text-lg text-fog">{lead}</p>}
      {children}
    </section>
  );
}

function Fact({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-3 sm:gap-6">
      <dt className="min-w-0 text-mist">{k}</dt>
      <dd className="max-w-[55%] text-right text-white">{v}</dd>
    </div>
  );
}

function TxLink({ tx, label }: { tx: string; label?: string }) {
  return (
    <a className="font-mono text-xs text-signal hover:underline" href={`${TX}${tx}`} target="_blank" rel="noreferrer">
      {label ?? `tx ${tx.slice(0, 8)}`}
    </a>
  );
}

export default function Landing() {
  const proof = measured.proof;
  const bench = measured.bench?.summary;
  const acc = proof?.accounts;
  // Transactions and accounts come from the same proof run, so they always match.
  const stepTx = (name: string) => proof?.steps.find((x) => x.step === name)?.tx ?? "";
  const sendTx = stepTx("Send privately");
  const hiddenInvoiceTx = stepTx("Pay an invoice from a hidden balance");
  const attacks = measured.attacks;
  const refused = attacks.filter((a) => a.refused).length;

  return (
    <>
      {/* 1. Hero */}
      <section className="grid grid-cols-1 items-center gap-14 pb-24 pt-16 lg:grid-cols-[1.15fr_1fr] lg:pt-24">
        <div>
          <h1 className="anim-rise text-[2.1rem] font-light min-[340px]:text-[2.5rem] leading-[1.02] tracking-tight text-white sm:text-5xl lg:text-[4.6rem]">
            The confidential wallet for Stellar.
          </h1>
          <p className="mt-7 max-w-xl text-lg text-fog">
            Hushfold hides your balances and payment amounts from everyone but you and the people you choose, and its private pool hides who you pay.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href="/app" className="press rounded-full bg-signal px-6 py-3 text-center font-medium text-night hover:bg-[#F2B657]">
              Open Hushfold
            </Link>
            <a href="#judges" className="press rounded-full border border-line px-6 py-3 text-center font-medium text-fog hover:border-fog hover:text-white">
              Judges start here
            </a>
          </div>
          <ol className="mt-10 hidden max-w-xl grid-cols-5 gap-x-5 lg:grid">
            {[
              ["Hold", "sealed balances", "#hold"],
              ["Receive", "straight into them", "#receive"],
              ["Send", "amount hidden", "#send"],
              ["Prove", "one payment", "#prove"],
              ["Pool", "who, hidden", "#pool"],
            ].map(([verb, what, href], i) => (
              <li key={verb}>
                <a href={href} className="group block border-t border-line pt-3 transition-colors duration-200 hover:border-signal">
                  <span className="font-mono text-xs text-signal">0{i + 1}</span>
                  <span className="mt-1 block font-medium text-white">{verb}</span>
                  <span className="block text-sm text-mist group-hover:text-fog">{what}</span>
                </a>
              </li>
            ))}
          </ol>
          <p className="mt-8 text-sm text-mist">Live on Stellar testnet. No extension and no XLM needed: the wallet can make you a test account, and Hushfold pays the network fees.</p>
        </div>
        <div className="flex justify-center lg:justify-end">
          <HeroWallet />
        </div>
      </section>

      {/* 2. Problem */}
      <Section
        id="problem"
        title="On Stellar, every balance is public."
        lead="Anyone with your address can open it on an explorer, with no account and no permission, and read what you hold and every payment you receive."
      >
        {measured.market && (
          <div className="lift mt-12 grid gap-6 rounded-3xl border border-line bg-surface p-6 sm:p-7 md:grid-cols-[auto_1fr] md:items-center md:gap-8">
            <div className="num whitespace-nowrap font-mono text-5xl font-light text-signal sm:text-6xl">{Math.round(measured.market.shareOfPaymentsTo2PlusPayerRecipients)}%</div>
            <div>
              <p className="text-lg text-white">
                of USDC payments on Stellar went to just {measured.market.recipientsWith2PlusPayers} accounts that are each paid by several different
                payers. Every one of those payers can open the account and see the others, with amounts.
              </p>
              <p className="mt-2 text-sm text-mist">
                Measured on mainnet: {measured.market.usdcPayments.toLocaleString("en-US")} payments, ${measured.market.usdcVolume.toLocaleString("en-US")}, {measured.market.window.from.slice(0, 16).replace("T", " ")} to {measured.market.window.to.slice(0, 16).replace("T", " ")} UTC, read
                from Horizon. They include businesses, exchanges and payment services.{" "}
                <a className="text-signal hover:underline" href={`https://github.com/Shanks-btc/Hushfold/blob/main/bench/results/${measured.market.file}`} target="_blank" rel="noreferrer">
                  Data
                </a>
              </p>
            </div>
          </div>
        )}
        <div className="mt-12 grid gap-12 lg:grid-cols-2">
          <div>
            <p className="text-fog">
              A freelancer paid in USDC shows every client what the others pay. A business shows suppliers, customers and competitors its revenue
              and its bills. And hiding everything is not the answer either: an auditor, a tax office or a client asking for proof must still
              be able to check what they are owed.
            </p>
            <div className="mt-10 space-y-6">
              {[
                ["payroll, institutional settlement, everyday payments — require transaction privacy.", "Stellar developer docs", "https://developers.stellar.org/docs/build/apps/privacy"],
                ["Payroll, supplier payment, and internal treasury finance all demand confidential financial transactions.", "Stellar Development Foundation", "https://stellar.org/blog/developers/financial-privacy"],
                ["I'd love to see more projects emerge in this lane.", "Stellar developer meeting, 23 July 2026, on private payments for businesses", "https://developers.stellar.org/meetings/2026/07/23"],
              ].map(([q, who, href]) => (
                <figure key={href} className="border-l border-signal/60 pl-5 transition-colors duration-300 hover:border-signal">
                  <blockquote className="text-lg font-light text-white">&ldquo;{q}&rdquo;</blockquote>
                  <figcaption className="mt-1 text-sm">
                    <a className="text-mist hover:text-white" href={href} target="_blank" rel="noreferrer">
                      {who}
                    </a>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
          <div className="lift seal-hover rounded-3xl border border-line bg-surface p-7">
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="min-w-0 font-medium text-white">An ordinary account, on StellarExpert</h3>
              <a
                className="shrink-0 whitespace-nowrap text-sm text-signal hover:underline"
                href="https://stellar.expert/explorer/testnet/account/GD7BBVPP74ONCPYXCDZFII4TGVSE7K34ZBK5FNAYH3R447RYXQDJTP7E"
                target="_blank"
                rel="noreferrer"
              >
                Open it
              </a>
            </div>
            <p className="mt-1 text-sm text-mist">The test account on the card above. No sign-in needed to see this.</p>
            <dl className="mt-6">
              <Fact k="Public balances" v="shown, with a value in USD" />
              <Fact k="Payments" v="counted, and each one opens" />
              <Fact k="Balance over time" v="drawn as a chart" />
              <Fact k="Its Hushfold balance" v={<span className="seal-bar w-[6em]" aria-label="not shown" />} />
            </dl>
          </div>
        </div>
      </Section>

      {/* 3. Hold */}
      <Section
        id="hold"
        step="01  Hold"
        title="Your balance, sealed."
        lead="Hushfold keeps USDC, EURC and XLM in confidential balances (OpenZeppelin Confidential Tokens). Your wallet decrypts the numbers; the ledger holds encrypted commitments and checks a proof for every move."
      >
        <div className="mt-12">
          <BigNumber tx={sendTx} />
        </div>
        <div className="mt-12 grid gap-8 lg:grid-cols-[1fr_1.4fr] lg:items-start">
          <div className="lift rounded-2xl border border-line bg-surface p-6">
            <h3 className="font-medium text-white">Hide what you already hold</h3>
            <p className="mt-2 text-sm text-fog">
              USDC, EURC or XLM in your normal Stellar balance moves into your sealed balance in one click. The amount moved in is public; your
              balance after it is not.
            </p>
          </div>
          <div>
        <div className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
          {ASSETS.map((a) => (
            <div key={a.code} className="min-w-0 bg-night p-5 transition-colors duration-300 hover:bg-surface">
              <span className="block text-xl font-light text-white">{a.code}</span>
              <span className="block text-xs text-mist">{a.code === "XLM" ? "native" : "Circle, testnet"}</span>
              <p className="mt-3 text-sm text-mist">
                Confidential token{" "}
                <a className="whitespace-nowrap font-mono text-fog hover:text-white" href={`https://stellar.expert/explorer/testnet/contract/${a.ctoken}`} target="_blank" rel="noreferrer">
                  {short(a.ctoken)}
                </a>
              </p>
            </div>
          ))}
        </div>
          </div>
        </div>
      </Section>

      {/* 4. Receive */}
      <Section
        id="receive"
        step="02  Receive"
        title="Get paid straight into it."
        lead="People pay you the way they always pay on Stellar, and the money lands sealed. The person paying needs nothing new."
      >
        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {[
            ["To your address", "A payer sends USDC, EURC or XLM through Hushfold's inbox contract, and it lands in your sealed balance in the same transaction. Fee 0.25%."],
            ["From another chain", "USDC burned with Circle CCTP on another chain is minted on Stellar and sealed by the same inbox, in one Stellar transaction. Tested from Arc testnet."],
            ["Before you sign up", "Someone can pay you before you have used Hushfold. The inbox holds it; once you join you move it in, or take it out as plain tokens."],
            ["With an invoice", "Share an invoice id instead of your address. The payer's transaction never names you; Hushfold's invoice service pays you by confidential transfer, about 15 seconds later."],
          ].map(([t, d]) => (
            <div key={t} className="lift rounded-2xl border border-line bg-surface p-6">
              <h3 className="font-medium text-white">{t}</h3>
              <p className="mt-2 text-sm text-fog">{d}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* 5. Send */}
      <Section
        id="send"
        step="03  Send"
        title="Send without showing the amount."
        lead="Every send is proved in your browser and checked on chain. Your keys never leave this browser, and Hushfold pays the network fee."
      >
        <div className="mt-12 grid gap-12 lg:grid-cols-[1fr_1.1fr]">
          <dl>
            <Fact k="Send privately" v="8.5 s, proof included" />
            <Fact k="Pay an invoice from your sealed balance" v="names no one" />
            <Fact k="Withdraw to your public balance" v="the amount out is public, what is left is not" />
            <Fact k="XLM needed for fees" v="none: Hushfold pays them" />
            <Fact k="Keys held by this site" v="none" />
          </dl>
          <ol className="space-y-4">
            {[
              ["Sign once", "Your wallet signs a fixed message. Your confidential keys are derived from it, so the same wallet always opens the same balance."],
              ["Prove locally", "Each send or withdrawal builds a proof in your browser that the move is valid, without revealing the amount."],
              ["The chain checks", "The confidential token's on-chain verifier accepts the proof and updates the sealed balances. Hushfold's sponsor pays the fee."],
            ].map(([t, d], i) => (
              <li key={t} className="lift flex gap-5 rounded-2xl border border-line p-5">
                <span className="num whitespace-nowrap font-mono text-sm text-signal">0{i + 1}</span>
                <span>
                  <span className="block font-medium text-white">{t}</span>
                  <span className="mt-1 block text-sm text-fog">{d}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </Section>

      {/* 6. Prove */}
      <Section id="prove" step="04  Prove" title="Show one payment. Nothing else." lead="Privacy that still answers to the people who need to check.">
        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          <div className="lift rounded-3xl border border-line p-7">
            <h3 className="text-xl font-light text-white">A receipt for one payment</h3>
            <p className="mt-2 text-fog">
              A client or a tax office sends you a request. You answer with a receipt that proves one payment&apos;s amount to them alone. They check
              it without an account; your balance and your other payments stay sealed.
            </p>
            <div className="mt-6 rounded-2xl bg-paper p-5 text-sm text-ink">
              <div className="flex justify-between">
                <span className="font-medium">Receipt verified</span>
                <TxLink tx={sendTx} />
              </div>
              <p className="mt-2">
                <span className="font-mono">{acc ? short(acc.payer) : "payer"}</span> sent <span className="num whitespace-nowrap font-mono font-medium">1.2345678 XLM</span> to{" "}
                <span className="font-mono">{acc ? short(acc.business) : "business"}</span>.
              </p>
              <div className="mt-4 grid grid-cols-6 gap-1.5" aria-label="The account's other payments stay hidden">
                {Array.from({ length: 12 }).map((_, i) => (
                  <span key={i} className={`h-6 rounded ${i === 4 ? "bg-signal" : "seal-bar !h-6 !w-full"}`} />
                ))}
              </div>
              <p className="mt-2 text-xs text-ink/60">One payment shown. Every other one stays sealed.</p>
            </div>
          </div>
          <div className="lift rounded-3xl border border-line p-7">
            <h3 className="text-xl font-light text-white">A view key, for the people you choose</h3>
            <p className="mt-2 text-fog">
              Hand someone a view key. With no wallet, they see your balance and every payment, with a statement that adds up to it. The key
              is checked against your account on chain before it opens, and it can never spend. A business can also register its own auditor key,
              so only the holder of that key reads its payments: Hushfold, other businesses and the public cannot.
            </p>
            {bench && (
              <dl className="mt-6">
                <Fact k="Payments readable with the business's auditor key" v={<span className="num whitespace-nowrap font-mono text-signal">{bench.auditorKeyDecrypts} of {bench.payments}</span>} />
                <Fact k="Readable with any other key" v={<span className="num whitespace-nowrap font-mono">{bench.randomKeyDecrypts} of {bench.payments}</span>} />
              </dl>
            )}
          </div>
        </div>
      </Section>

      {/* 6b. Pool */}
      <Section id="pool" step="+  Pool" title="Hide who you pay, too." lead="Zero-knowledge proofs, made in your browser and verified on Stellar.">
        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          <div className="lift rounded-3xl border border-line p-7">
            <h3 className="text-xl font-light text-white">A private pool in the same wallet</h3>
            <p className="mt-2 text-fog">
              Move XLM or USDC into Hushfold&apos;s private pool and pay anyone by their Stellar address. Each step carries a Groth16 proof on BN254,
              made in your browser and checked on chain. Hushfold&apos;s relay sends it, so the transaction names neither of you.
            </p>
          </div>
          <div className="lift rounded-3xl border border-line p-7">
            <h3 className="text-xl font-light text-white">Measured on the live site</h3>
            <dl className="mt-4">
              <Fact k="Private sends with the sender's address in them" v={<span className="num whitespace-nowrap font-mono text-signal">0 of 20</span>} />
              <Fact k="With the recipient's address" v={<span className="num whitespace-nowrap font-mono text-signal">0 of 20</span>} />
              <Fact k="With the amount" v={<span className="num whitespace-nowrap font-mono text-signal">0 of 20</span>} />
            </dl>
          </div>
        </div>
      </Section>

      {/* 7. Checked */}
      <Section
        id="checked"
        title="Checked on testnet, not claimed."
        lead="Every number here comes from a result file in the repository, and one command re-checks all of it against the chain."
      >
        <div className="mt-12">
          <Tabs
            tabs={[
              {
                label: "Every flow",
                badge: proof ? `${proof.steps.filter((x) => x.ok).length}/${proof.steps.length}` : "",
                body: proof ? (
                  <div>
                    <p className="max-w-2xl text-fog">
                      A script made fresh accounts and ran each flow against the live {proof.asset} inbox on {proof.ranAt.slice(0, 10)}.
                    </p>
                    <ol className="mt-6 divide-y divide-line border-y border-line">
                      {proof.steps.map((x, i) => (
                        <li key={x.step} className="grid gap-1 py-3 sm:grid-cols-[2.5rem_1fr_auto] sm:items-baseline sm:gap-4">
                          <span className="num whitespace-nowrap font-mono text-sm text-mist">{String(i + 1).padStart(2, "0")}</span>
                          <span>
                            <span className="block text-white">{x.step}</span>
                            <span className="block text-sm text-mist">{x.result.replace(/\s*\((held by )?tx [0-9a-f]{64}\)/g, "")}</span>
                          </span>
                          {x.tx && <TxLink tx={x.tx} />}
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null,
              },
              {
                label: "Measured",
                badge: bench ? `${bench.payments - bench.amountFoundInTx}/${bench.payments}` : "",
                body: bench ? (
                  <div>
                    <p className="max-w-2xl text-fog">
                      {bench.payments} confidential {bench.asset} payments with random amounts. For each, everything the network stores about the
                      transaction was searched for the amount.
                    </p>
                    <dl className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                      {[
                        [`${bench.amountFoundInTx} of ${bench.payments}`, "payments where the amount appears anywhere in the transaction"],
                        [`${bench.recipientDecryptsExactly} of ${bench.payments}`, "decrypted to the exact amount by the recipient"],
                        [`${bench.randomKeyDecrypts} of ${bench.payments}`, "readable with any key but the right ones"],
                        [`${bench.medianProveSeconds} s`, "middle time to make a proof"],
                        [`${bench.medianSubmitSeconds} s`, "middle time to submit"],
                        [`${(bench.medianFeeStroops / 1e7).toFixed(4)} XLM`, "middle network fee per payment"],
                      ].map(([v, l]) => (
                        <div key={l}>
                          <dd className="num whitespace-nowrap font-mono text-4xl font-light text-white">{v}</dd>
                          <dt className="mt-2 text-sm text-mist">{l}</dt>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : null,
              },
              {
                label: "Attacked",
                badge: `${refused}/${attacks.length}`,
                body: (
                  <div>
                    <p className="max-w-2xl text-fog">Run for real against the testnet contracts and the invoice service before anyone else could.</p>
                    <ul className="mt-6 divide-y divide-line border-y border-line">
                      {attacks.map((a) => (
                        <li key={a.attack} className="grid gap-1 py-3 sm:grid-cols-[1fr_auto] sm:items-baseline sm:gap-6">
                          <span>
                            <span className="block text-white">{a.attack}</span>
                            <span className="block text-sm text-mist">{a.how}</span>
                          </span>
                          <span className="text-sm">
                            <span className={a.refused ? "text-ok" : "text-warn"}>{a.refused ? (a.attack.startsWith("Front-run") ? "Recovered" : a.attack.startsWith("Get an invoice paid out twice") ? "Paid once" : "Refused") : "Not refused"}</span>
                            {a.tx && (
                              <span className="ml-3">
                                <TxLink tx={a.tx} />
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
              },
            ]}
          />
        </div>
      </Section>

      {/* 8. Stellar */}
      <Section id="stellar" title="Built on Stellar.">
        <div className="mt-12">
          <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Soroban contracts", "One inbox per asset: receive, hold, claim, invoices, cross-chain relay."],
              ["OpenZeppelin Confidential Tokens", "Encrypted balances, proofs checked on chain, an encrypted copy for each side's auditor."],
              ["Stellar Asset Contracts", "USDC, EURC and native XLM, moved through the token interface."],
              ["Contract authorisation", "The payer signs once; the inbox deposits into the confidential token itself."],
              ["Circle CCTP V2", "Circle's forwarder mints to the inbox; the inbox checks Circle's attester signatures itself."],
              ["SEP-53 message signing", "Your confidential keys come from your wallet's signature."],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="font-medium text-white">{k}</dt>
                <dd className="mt-1 text-sm text-fog">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>

      {/* 9. Judges */}
      <Section id="judges" title="Judges start here.">
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {[
            ["1 minute", "Open the proof", "Every flow links to its transaction on the explorer.", "#checked", "See every flow"],
            ["3 minutes", "Use the wallet", 'Open Hushfold, press "Use a test account", pick XLM, register, send privately.', "/app", "Open Hushfold"],
            ["3 minutes", "Check every claim", "One command checks the deployed code and every result against the chain.", `${REPO}#judges-start-here`, "Read the guide"],
          ].map(([n, t, d, href, link]) => (
            <div key={t} className="lift rounded-2xl border border-line p-6">
              <div className="text-xs text-mist">{n}</div>
              <h3 className="mt-1 text-lg font-light text-white">{t}</h3>
              <p className="mt-2 text-sm text-fog">{d}</p>
              <a href={href} className="link-u mt-4 inline-block text-sm text-signal">
                {link}
              </a>
            </div>
          ))}
        </div>
        <pre className="mt-6 whitespace-pre-wrap break-all rounded-2xl border border-line bg-surface p-4 font-mono text-xs leading-relaxed text-white sm:p-5 sm:text-sm">
          git clone {REPO}
          {"\n"}cd Hushfold/operator &amp;&amp; npm install &amp;&amp; npm run verify
        </pre>
      </Section>

      {/* 10. Close */}
      <section className="border-t border-line py-24 text-center sm:py-32">
        <h2 className="text-4xl font-light tracking-tight text-white sm:text-5xl">Your balance is your business.</h2>
        <Link href="/app" className="press mt-10 inline-block rounded-full bg-signal px-7 py-3.5 font-medium text-night hover:bg-[#F2B657]">
          Open Hushfold
        </Link>
      </section>
    </>
  );
}
