import { Card } from "@/components/ui";
import { DEPLOYMENT } from "@/lib/config";

export default function HowPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">How it works</h1>
      <Card title="The problem">
        <p className="text-sm text-neutral-700">
          Every Stellar account balance and payment is public. A freelancer paid in USDC or EURC shows every client their income; a business shows
          competitors its suppliers and payroll. OpenZeppelin&apos;s Confidential Tokens hide balances and transfer amounts on Stellar, but
          they can only credit accounts that have registered keys, so you cannot simply pay someone into one.
        </p>
      </Card>
      <Card title="What Private Inbox adds">
        <ul className="list-disc space-y-2 pl-5 text-sm text-neutral-700">
          <li>
            <b>Pay anyone, in USDC, EURC or XLM.</b> Each asset has its own inbox contract (same code). It takes the payment and deposits it into the recipient&apos;s confidential balance in the same
            transaction. If they have not registered, it holds the payment; anyone can push it in once they do, or they can take it as plain USDC.
          </li>
          <li>
            <b>Invoices that name no one.</b> An invoice payment goes to the operator&apos;s pool account; the pool service pays the business with
            a confidential transfer. The chain shows the invoice id, not the business.
          </li>
          <li>
            <b>From other chains (USDC).</b> USDC burned on another chain with Circle CCTP V2 is minted and deposited by the USDC inbox. The inbox checks
            Circle&apos;s attestation itself if someone mints the message without crediting it.
          </li>
          <li>
            <b>Per-business auditors.</b> The confidential token uses our own auditor registry. Each business can register its own auditor key, so
            only its accountant can read its payments.
          </li>
        </ul>
      </Card>
      <Card title="What is public and what is hidden">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="py-1">Step</th>
              <th>Public</th>
              <th>Hidden</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            <tr>
              <td className="py-2 pr-2">Pay an account</td>
              <td className="pr-2">payer, recipient, amount of this payment</td>
              <td>recipient&apos;s balance and later activity</td>
            </tr>
            <tr>
              <td className="py-2 pr-2">Pay an invoice</td>
              <td className="pr-2">payer, amount paid in, invoice id</td>
              <td>which business was paid, and how much the pool paid it</td>
            </tr>
            <tr>
              <td className="py-2 pr-2">Send privately</td>
              <td className="pr-2">sender and recipient</td>
              <td>amount, both balances</td>
            </tr>
            <tr>
              <td className="py-2 pr-2">Withdraw</td>
              <td className="pr-2">account and amount withdrawn</td>
              <td>the balance left</td>
            </tr>
          </tbody>
        </table>
      </Card>
      <Card title="Limits, stated plainly">
        <ul className="list-disc space-y-2 pl-5 text-sm text-neutral-700">
          <li>
            The on-chain verifier (Nethermind&apos;s Soroban UltraHonk verifier) only supports the non-zero-knowledge proof flavour today, so proofs
            are not guaranteed to hide their private inputs. Amounts and balances are still encrypted in events and committed on chain. A fully
            zero-knowledge rail (Nethermind&apos;s Stellar Private Payments, Groth16) is the planned next step.
          </li>
          <li>Neither the inbox contract, the confidential token library nor the SDK has been audited. Testnet only.</li>
          <li>The pool operator knows which business each invoice belongs to and holds invoice funds briefly.</li>
          <li>Balances are rebuilt from events; the public RPC keeps about a week of them, so open the app at least weekly or run an indexer.</li>
        </ul>
      </Card>
      <Card title="Contracts (testnet)">
        <table className="w-full text-left text-xs">
          <thead className="text-neutral-500">
            <tr>
              <th className="py-1">Asset</th>
              <th>Inbox</th>
              <th>Confidential token</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {DEPLOYMENT.assets.map((a) => (
              <tr key={a.code}>
                <td className="py-1 font-sans">{a.code}</td>
                <td className="break-all pr-2">{a.inbox}</td>
                <td className="break-all">{a.ctoken}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-neutral-500">
          Auditor registry <code>{DEPLOYMENT.auditorRegistry}</code> · pool account <code>{DEPLOYMENT.pool}</code>
        </p>
      </Card>
    </>
  );
}
