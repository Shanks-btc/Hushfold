import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { DocsNav } from "@/components/docs-nav";
import { DEPLOYMENT } from "@/lib/config";
import measured from "@/lib/measured.json";

export const metadata: Metadata = {
  title: "Hushfold docs: how the confidential wallet works",
  description: "How Hushfold seals your balances on Stellar, how you get paid into them, send, and prove one payment. What is sealed and what is not.",
};

const SPONSOR = "GDWJ4YZ5JKFWSL3JAUOHRTN3X4YEHOR2VSME3YYMODOTFKAC5YLGPFG7";

const SECTIONS = [
  { id: "problem", label: "The problem" },
  { id: "four-steps", label: "Hold, Receive, Send, Prove" },
  { id: "sealed", label: "How a balance is sealed" },
  { id: "inbox", label: "Getting paid into it" },
  { id: "invoices", label: "Invoices that name no one" },
  { id: "proving", label: "Receipts, view keys, auditors" },
  { id: "pool", label: "The private pool: hide who you pay" },
  { id: "mainnet", label: "Why testnet" },
  { id: "fees", label: "Fees: Hushfold pays them" },
  { id: "end-to-end", label: "A payment, end to end" },
  { id: "using", label: "Using the wallet" },
  { id: "hidden", label: "What is sealed, what is not" },
  { id: "stellar", label: "On Stellar" },
  { id: "checked", label: "Checked, not claimed" },
  { id: "stack", label: "Tech stack" },
  { id: "faq", label: "FAQ" },
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-line py-12 first:border-t-0 first:pt-0">
      <h2 className="text-3xl font-light tracking-tight text-white">{title}</h2>
      <div className="docs-body mt-6 space-y-4 text-[1.02rem] leading-7 text-fog">{children}</div>
    </section>
  );
}

function Id({ children }: { children: string }) {
  return (
    <a
      href={`https://stellar.expert/explorer/testnet/${children.startsWith("C") ? "contract" : "account"}/${children}`}
      target="_blank"
      rel="noreferrer"
      className="break-all rounded bg-raised px-1.5 py-0.5 font-mono text-[0.8rem] text-fog hover:text-white"
    >
      {children}
    </a>
  );
}

function Steps({ items }: { items: [string, ReactNode][] }) {
  return (
    <ol className="space-y-4">
      {items.map(([t, d], i) => (
        <li key={t} className="flex gap-4">
          <span className="num mt-0.5 font-mono text-sm text-signal">{i + 1}</span>
          <span>
            <span className="block font-medium text-white">{t}</span>
            <span className="mt-1 block">{d}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function DocsPage() {
  const proof = measured.proof;
  const proofOk = proof.steps.filter((s) => s.ok).length;
  const attacks = measured.attacks;
  const refused = attacks.filter((a) => a.refused).length;
  const fee = (DEPLOYMENT.assets[0]?.feeBps ?? 25) / 100;

  return (
    <div className="grid gap-12 py-14 lg:grid-cols-[14rem_1fr] lg:gap-16">
      <aside className="hidden lg:block">
        <div className="sticky top-24">
          <DocsNav items={SECTIONS} />
          <Link href="/app" className="press mt-8 inline-block rounded-full border border-signal/60 px-4 py-1.5 text-sm font-medium text-white hover:bg-signal hover:text-night">
            Open Hushfold
          </Link>
        </div>
      </aside>

      <article className="min-w-0 max-w-3xl">
        <header className="pb-12">
          <p className="font-mono text-sm text-signal">Docs</p>
          <h1 className="mt-4 text-4xl font-light leading-[1.05] tracking-tight text-white sm:text-6xl">Your balance is your business.</h1>
          <p className="mt-6 text-xl leading-8 text-fog">
            Hushfold is a privacy-focused confidential wallet for Stellar: it hides your balances and payment amounts from everyone but you and the people you choose, and its private pool hides who you pay.
            Your money stays sealed, and you choose who sees one payment.
          </p>
          <nav aria-label="Contents" className="mt-8 flex flex-wrap gap-x-4 gap-y-2 text-sm lg:hidden">
            {SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="link-u text-mist hover:text-white">
                {s.label}
              </a>
            ))}
          </nav>
        </header>

        <Section id="problem" title="The problem">
          <p>
            Every Stellar balance is public. Anyone with your address can open it on an explorer, with no account and no permission, and read what
            you hold, every payment you receive and who sent it.
          </p>
          <p>
            For a freelancer paid in USDC, that means every client sees what the others pay. For a business, it shows suppliers, customers and
            competitors its revenue and its bills. On Stellar mainnet,{" "}
            <span className="text-white">{Math.round(measured.market.shareOfPaymentsTo2PlusPayerRecipients)}% of USDC payments</span>{" "}in our sample
            went to accounts paid by several different payers, every one of whom can read the others&apos; payments.
          </p>
          <p>
            Hiding everything is not the answer either. An auditor, a tax office or a client asking for proof must still be able to check what
            they are owed. Hushfold keeps amounts sealed by default and lets you show one payment, to one person, when you choose.
          </p>
        </Section>

        <Section id="four-steps" title="Hold, Receive, Send, Prove">
          <p>The wallet follows your money in four steps. The same four buttons sit under your balance in the app.</p>
          <div>
            <table className="w-full text-left text-sm">
              <thead className="hidden text-mist sm:table-header-group">
                <tr className="border-b border-line">
                  <th className="py-2 pr-4 font-normal"> </th>
                  <th className="py-2 pr-4 font-normal">What you do</th>
                  <th className="py-2 font-normal">What the chain shows</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[
                  ["Hold", "Keep USDC, EURC and XLM in sealed balances. Hide what you already hold in one click.", "Encrypted commitments, never your balance"],
                  ["Receive", "Get paid to your address, from another chain, before you have signed up, or by an invoice that does not name you.", "The payment going in; nothing after it"],
                  ["Send", "Send privately, pay an invoice, withdraw. Hushfold pays the network fee.", "Who sent to whom, never the amount"],
                  ["Prove", "Give one person a receipt for one payment, or give someone you choose a view key that reads your balance and payments but can never spend.", "Nothing more"],
                ].map(([a, b, c]) => (
                  <tr key={a} className="block py-3 sm:table-row sm:py-0">
                    <td className="block font-medium text-white sm:table-cell sm:py-3 sm:pr-4 sm:align-top">{a}</td>
                    <td className="block pt-1 sm:table-cell sm:py-3 sm:pr-4 sm:align-top">{b}</td>
                    <td className="block pt-1 sm:table-cell sm:py-3 sm:align-top">
                      <span className="text-mist sm:hidden">On chain: </span>
                      {c}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section id="sealed" title="How a balance is sealed">
          <p>
            Each asset lives in an <span className="text-white">OpenZeppelin Confidential Token</span> on Stellar. The token contract does not store
            numbers: it stores encrypted commitments to your balance. Every move (a send, a withdrawal) carries a proof, made in your browser, that the
            move is valid: you own the balance, you have enough, and nothing is created or lost. The token&apos;s on-chain verifier checks the proof
            before anything changes.
          </p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <span className="text-white">Your keys come from your wallet.</span> Hushfold asks your Stellar wallet to sign a fixed message
              (SEP-53) and derives your confidential keys from that signature. The same wallet always opens the same balance, on any device. There is
              no Hushfold account, and the site holds no keys.
            </li>
            <li>
              <span className="text-white">Spendable and received.</span> Money sent to you lands in a &quot;received&quot; balance. One click,
              &quot;Make it spendable&quot;, merges it into the balance you can send from.
            </li>
            <li>
              <span className="text-white">An encrypted copy for each side&apos;s auditor.</span> Every transfer carries the amount encrypted to the
              sender&apos;s auditor and to the recipient&apos;s auditor, the key each account chose when it registered.
            </li>
          </ul>
          <p>
            Proofs are made with Noir circuits and Barretenberg in your browser, so your amounts and keys never leave your device. A private send
            takes about 8.5 seconds, proof included.
          </p>
        </Section>

        <Section id="inbox" title="Getting paid into it">
          <p>
            A confidential token can only be paid by someone who already uses it. Hushfold&apos;s <span className="text-white">inbox contract</span>{" "}
            (one per asset) removes that limit: anyone can pay your ordinary Stellar address, and the money lands in your sealed balance in the same
            transaction.
          </p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <span className="text-white">To your address.</span> The payer signs one ordinary payment to the inbox; the inbox deposits it into your
              confidential balance. Fee {fee}%, and the contract refuses any fee above 1%.
            </li>
            <li>
              <span className="text-white">Before you sign up.</span> If you have not registered yet, the inbox holds the payment for you. Once you
              register, it can be moved into your sealed balance, or you can take it out as plain tokens.
            </li>
            <li>
              <span className="text-white">From another chain.</span> USDC burned with Circle CCTP on another chain, with a hook naming you, is minted
              on Stellar and sealed by the same inbox in one Stellar transaction. The inbox checks Circle&apos;s attestation signatures itself. Tested
              from Arc testnet.
            </li>
          </ul>
        </Section>

        <Section id="invoices" title="Invoices that name no one">
          <p>
            Share an invoice id instead of your address. The payer pays the invoice to a shared pool account, so the payer&apos;s transaction never
            names you. Hushfold&apos;s invoice service then pays you by confidential transfer: the payout names you as the recipient, with the amount
            hidden.
          </p>
          <p>
            The service does not wait to poll. Right after paying, the payer&apos;s app tells it which transaction paid; it checks that transaction on
            chain and pays you at once (16 seconds from payment to payout in the live proof run). Your invoice page asks again when you open it, and a
            daily job pays anything left. Paying from your sealed balance works too: then the payment shows neither the amount, nor the invoice, nor
            you.
          </p>
        </Section>

        <Section id="proving" title="Receipts, view keys, auditors">
          <p>
            <span className="text-white">A receipt for one payment.</span> Someone who wants proof (a client, a tax office) creates a request code in
            Hushfold and sends it to you. You pick the payment and answer with a receipt. They check it in their browser with no account: it proves
            that one payment&apos;s amount to them alone, and nothing about your balance or your other payments. The check runs five stages: the
            verifying key, the payment&apos;s event on chain, the account, the proof itself, and decryption. A receipt with one character changed is
            refused, and a receipt made for someone else does not verify.
          </p>
          <p>
            <span className="text-white">A view key, for the people you choose.</span> Each account has a viewing key per asset, separate from the secret
            that spends. Prove → Share a view key gives it as one code or link. Whoever you give it to opens it on the View page with no wallet and sees your
            balance, every payment with its amount, whether they add up, and a CSV statement. The page checks the key against the viewing key your
            account registered on chain first, so a changed key, or your key used for another account, is refused. A view key can&apos;t make a proof,
            so it can&apos;t spend. It can&apos;t be taken back either, and it keeps reading new payments: share it like you&apos;d share your books.
          </p>
          <p>
            <span className="text-white">Your history, complete.</span> A Stellar RPC node keeps about a week of events, and a sealed balance is
            rebuilt from every event since you registered. Hushfold keeps an archive of its tokens&apos; events, so your balance and history still
            open after a week. The archive is not trusted: a balance rebuilt from it must match the encrypted balance on chain, and the history must
            add up to the balance, or the wallet says so.
          </p>
          <p>
            <span className="text-white">Proofs you can see.</span> Each proof your browser makes is checked there before it is sent, and a proof
            receipt shows what it proved, how long it took and its size.
          </p>
          <p>
            <span className="text-white">Your auditor, your key.</span> Every account registers with an auditor. A business can register its own
            auditor key (in the wallet&apos;s ? menu, &quot;For businesses&quot;) and pick it when it registers. Only the holder of that key then reads its books with
            that key; Hushfold, other businesses and the public cannot.
          </p>
        </Section>

        <Section id="pool" title="The private pool: hide who you pay">
          <p>
            A sealed balance hides how much; the chain still shows that one account paid another. The private pool hides who, too. It is
            Nethermind&apos;s Stellar Private Payments, which Hushfold deployed as its own pools for XLM and USDC. Each pool transaction carries a{" "}
            <span className="text-white">Groth16 zero-knowledge proof on the BN254 curve</span>, made in your browser and checked on chain by the
            pool&apos;s verifier contract: you own the notes you spend, they weren&apos;t spent before, and nothing is created from nothing.
          </p>
          <p>
            <span className="text-white">Nobody&apos;s address in it.</span> Hushfold&apos;s relay submits private sends and withdrawals and pays their
            fee, so the transaction names only the relay. It signs nothing but a pool transfer or withdrawal with itself as sender, and the proof
            binds where the money goes, so it can&apos;t redirect it. After each send, the app reads the transaction back from the chain and shows
            that neither address nor the amount is in it. In 20 measured sends: sender 0 of 20, recipient 0 of 20, amount 0 of 20.
          </p>
          <p>
            <span className="text-white">Pay anyone by link.</span> In Pool → Send privately → <em>As a link</em>, the money goes privately to fresh
            keys inside a link. Whoever opens it, with no account and no wallet, claims it to any Stellar address or into their own pool; Hushfold&apos;s
            relay submits the claim. The link&apos;s secret stays after the <code>#</code>, which browsers never send to a server. Anyone with the link
            can claim it once, so send it privately; until it&apos;s claimed, you can take it back.
          </p>
          <p>
            <span className="text-white">Prove funds, with Hushfold&apos;s own circuit.</span> Someone asks on /funds for proof that you hold at least an
            amount. Your browser proves it with Hushfold&apos;s own zero-knowledge circuit, and Hushfold&apos;s contract verifies it on chain and asks the
            pool that your notes are real and unspent. They learn &quot;at least that much&quot;, not your balance, your notes or your address.
          </p>
          <p>
            <span className="text-white">Prove one pool note.</span> The person checking makes a request code at /verify, with no wallet. You
            answer from a note on the Pool page with a receipt: a zero-knowledge proof that you own that note and its amount, made for their
            request. They see that note, and when it&apos;s spent; nothing else you hold.
          </p>
          <p>
            <span className="text-white">What stays public:</span> moving money in (your account and the amount) and withdrawing (the amount and
            where it goes). Your pool keys come from your wallet&apos;s signature, so the same wallet on another device finds the same notes. Pools
            are a reference implementation, not yet audited, with circuit keys from a small trusted setup: testnet only.
          </p>
        </Section>

        <Section id="mainnet" title="Why testnet, and what mainnet needs">
          <p>
            Hushfold runs on testnet on purpose. The private pools are a reference implementation, not yet audited, with circuit keys from a
            four-person setup; the confidential token verifier does not yet use full zero-knowledge proofs. Before real money: an independent audit
            of Hushfold&apos;s contract, relay and fee sponsor; audited pools with keys from a large public ceremony; OpenZeppelin&apos;s full
            zero-knowledge verifier; admin keys behind a multisig with a delay; more than one relay; an accountable block-list operator; low pool
            limits to start; and Hushfold&apos;s own RPC and event indexer.
          </p>
        </Section>

        <Section id="fees" title="Fees: Hushfold pays them">
          <p>
            You need no XLM for Hushfold actions. You sign your transaction as usual; the wallet sends it to Hushfold&apos;s fee sponsor, which wraps
            it in a fee-bump transaction and pays the network fee. A fee bump only adds who pays: it cannot change or authorize anything inside your
            transaction.
          </p>
          <p>
            The sponsor pays only for one call to a Hushfold contract (register, hide, make spendable, send, withdraw, pay, pay an invoice, claim),
            caps the fee, and allows each account 40 sponsored transactions a day. It can also open a new account with its reserve sponsored, so a
            user can start with 0 XLM. If the sponsor says no, the wallet sends the transaction itself and you pay the fee as before.
          </p>
        </Section>

        <Section id="end-to-end" title="A payment, end to end">
          <Steps
            items={[
              ["Hide", "You move 5 XLM from your public balance into your sealed one. The deposit shows 5 XLM going in; your balance after it does not appear anywhere."],
              ["Receive", "A client pays your invoice from their own wallet. Their transaction names the pool, not you; the invoice service pays you by confidential transfer seconds later."],
              ["Send", "You pay a supplier 1 XLM privately. Your browser builds the proof; the chain sees that you paid the supplier, never how much."],
              ["Prove", "A client asks for proof of that payment. You send a receipt; they check it with no account and see 1 XLM for that payment, and nothing else."],
            ]}
          />
        </Section>

        <Section id="using" title="Using the wallet">
          <Steps
            items={[
              [
                "Open it",
                <>
                  Press <span className="text-white">Open Hushfold</span>. Connect your wallet (Freighter, xBull, LOBSTR or Hana), or press &quot;Use a test account&quot; to get a funded
                  testnet account made in your browser.
                </>,
              ],
              ["Pick an asset and register", "Choose USDC, EURC or XLM at the top. Register once per asset: one proof in your browser opens your sealed balance."],
              ["Hide", "Move money from your public balance into the sealed one. The amount moved in is public; the balance after it is not."],
              ["Receive", "Copy your payment link, or create an invoice for a client. Payments land in your sealed balance; press Make it spendable when they arrive."],
              ["Send", "Pay a member, any Stellar address or an invoice, from your sealed balance (amount hidden) or your public one. Withdraw moves money back to your public balance."],
              ["Prove", "Give a receipt for one payment to whoever asked, or check a receipt someone sent you."],
            ]}
          />
          <p>
            Prefer a terminal? The same wallet runs from the command line: see{" "}
            <a className="link-u text-signal" href="https://github.com/Shanks-btc/Hushfold#use-it-from-the-command-line">
              the README
            </a>
            .
          </p>
        </Section>

        <Section id="hidden" title="What is sealed, what is not">
          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <p className="mb-2 font-medium text-white">Sealed from the public</p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>Your confidential balances</li>
                <li>The amount of every private send</li>
                <li>The amount of an invoice paid from a sealed balance, and which invoice it was</li>
                <li>The business behind an invoice, in the payer&apos;s transaction</li>
                <li>Everything a receipt does not show</li>
                <li>Everything, to anyone without your view key</li>
              </ul>
            </div>
            <div>
              <p className="mb-2 font-medium text-white">Visible by design</p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>Who sent to whom (addresses are public on Stellar)</li>
                <li>The amount moved in when you hide, and taken out when you withdraw</li>
                <li>A payment into the inbox from a public balance</li>
                <li>That an invoice payout went to a business (amount hidden)</li>
                <li>Everything, to the auditor you registered with</li>
              </ul>
            </div>
          </div>
          <p>
            Two things to know. The default auditor (id {DEPLOYMENT.defaultAuditorId}) is Hushfold&apos;s operator key: if you register with it,
            Hushfold&apos;s operator can read your payments. A business registers its own key so only the holder of that key reads its books. And the invoice
            service knows which business each invoice is for, because it pays the business.
          </p>
        </Section>

        <Section id="stellar" title="On Stellar">
          <p>Everything runs on Stellar testnet, in Soroban contracts you can open on the explorer:</p>
          <ul className="space-y-3">
            {DEPLOYMENT.assets.map((a) => (
              <li key={a.code}>
                <span className="font-medium text-white">{a.code}</span>
                <span className="mt-1 block text-sm">
                  Confidential token <Id>{a.ctoken}</Id>
                </span>
                <span className="mt-1 block text-sm">
                  Inbox <Id>{a.inbox}</Id>
                </span>
              </li>
            ))}
            <li className="text-sm">
              <span className="font-medium text-white">Invoice pool</span> <Id>{DEPLOYMENT.pool}</Id>
            </li>
            <li className="text-sm">
              <span className="font-medium text-white">Fee sponsor</span> <Id>{SPONSOR}</Id>
            </li>
          </ul>
          <p>
            Stellar features used: Soroban contracts, Stellar Asset Contracts for USDC, EURC and native XLM, contract authorisation (the payer signs
            once and the inbox deposits on their behalf), fee-bump transactions, sponsored reserves, SEP-53 message signing, and Circle CCTP V2.
          </p>
        </Section>

        <Section id="checked" title="Checked, not claimed">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <span className="text-white">
                Proof run: {proofOk} of {proof.steps.length} flows passed
              </span>{" "}
              against the live site and the deployed contracts, each with its transaction.
            </li>
            <li>
              <span className="text-white">
                {refused} of {attacks.length} attacks refused
              </span>
              , on the contracts, the invoice service and the fee sponsor, with the refused transactions.
            </li>
            <li>
              <span className="text-white">One command re-checks it all:</span>{" "}
              <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[0.8rem]">npm run verify</code> confirms the deployed contract code
              matches the repository and every recorded transaction on chain.
            </li>
          </ul>
          <p>
            <Link className="link-u text-signal" href="/#checked">
              See every flow and attack
            </Link>
          </p>
        </Section>

        <Section id="stack" title="Tech stack">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <span className="text-white">Contracts:</span> Rust and Soroban (the inbox, one per asset), OpenZeppelin Confidential Tokens.
            </li>
            <li>
              <span className="text-white">Proofs:</span> Noir circuits and Barretenberg, run in the browser.
            </li>
            <li>
              <span className="text-white">App:</span> Next.js and React on Vercel; the invoice service and fee sponsor are Vercel functions with a
              Redis store (Upstash).
            </li>
            <li>
              <span className="text-white">Cross-chain:</span> Circle CCTP V2, with attestations checked by the inbox.
            </li>
            <li>
              <span className="text-white">Source:</span>{" "}
              <a className="link-u text-signal" href="https://github.com/Shanks-btc/Hushfold">
                github.com/Shanks-btc/Hushfold
              </a>
              , MIT licence.
            </li>
          </ul>
        </Section>

        <Section id="faq" title="FAQ">
          {[
            [
              "Does Hushfold hold my money?",
              "No. Your balance lives in the confidential token contract on Stellar, and only your keys, derived in your browser, can move it. The one exception is an invoice payment, which sits in the pool account until the invoice service pays it out, usually within seconds.",
            ],
            ["Who can read my balance?", "You, and anyone you give your view key to. Your auditor reads your payments. Nobody else: not other users, not the public."],
            ["Can someone see who I pay?", "With a sealed balance, the chain shows who paid whom but not the amount. Through the private pool, a send shows only that Hushfold's relay sent a pool transaction: not you, not them, not the amount."],
            ["Do I need XLM?", "Not for Hushfold actions: Hushfold pays the network fee, up to 40 transactions a day per account."],
            [
              "What if the invoice service is down?",
              "The payment waits in the pool. It is paid out the next time the service runs: when the payer's app or your invoice page asks, or at the daily run.",
            ],
            ["Can I take my money out?", "Yes, any time: Withdraw moves it back to your public balance. The amount you take out is public."],
            ["Why testnet?", "Hushfold is built for Stellar Hacks: Full Orbit and runs on Stellar testnet, with test USDC, EURC and XLM."],
          ].map(([q, a]) => (
            <div key={q}>
              <p className="font-medium text-white">{q}</p>
              <p className="mt-1">{a}</p>
            </div>
          ))}
        </Section>

        <div className="border-t border-line pt-10">
          <Link href="/app" className="press inline-block rounded-full bg-signal px-6 py-3 font-medium text-night hover:bg-[#F2B657]">
            Open Hushfold
          </Link>
        </div>
      </article>
    </div>
  );
}
