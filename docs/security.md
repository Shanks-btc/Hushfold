# Security: who can see what, and what each part trusts

Hushfold runs on Stellar testnet. This page says what each party can see, what
each part of the system is trusted to do, and how each of those parts was
attacked. Every attack named here was run against the deployed contracts and
the live site; the results are in the README section
[We attacked it first](../README.md#we-attacked-it-first) and in
`bench/results/attacks-*.json`.

## Who can see what

| Who | Can see | Cannot see |
|---|---|---|
| Anyone reading the chain | Which accounts sent to which; amounts moved in from or out to a public balance; that an account paid the invoice pool | The amount of a private send; any sealed balance; which business an invoice paid |
| The recipient of a private payment | That payment's amount (they decrypt it) | The sender's balance or other payments |
| A verifier given a receipt | The amount of that one payment | Any other payment or balance |
| An account's auditor | Every payment of accounts registered with that auditor | Accounts registered with another auditor |
| Hushfold's operator | Payments of accounts that keep the default auditor (id 1, the operator's key) | Payments of accounts registered with their own auditor key |
| The invoice service | Which business each invoice is for, and the amount paid into the pool for it (it pays the business) | Balances, and payments that are not to the pool |
| The fee sponsor | The transactions it wraps, which are public anyway | Anything sealed in them |

The leak test behind "the amount is not on chain" searched everything the
network stores about 50 private payments: the amount appeared in 0 of 50
([Measured](../README.md#measured)). This measures what the chain stores.
OpenZeppelin is moving its verifier to full zero-knowledge proofs.

## Keys

- **Confidential keys** are derived in the browser from a signature by the
  user's wallet (SEP-53 message signing). Hushfold has no accounts and the site
  holds no user keys.
- **Test accounts** ("Use a test account") keep their secret key in the
  browser's localStorage. That is why they are offered on testnet only.
- **Server keys** (the pool account, the fee sponsor and the auditor registry
  manager) are Vercel environment variables, never in the repository. The names
  are listed in `app/.env.example`.

## What each part is trusted to do

**Inbox contract** (`contracts/hushfold-inbox`). It moves a payer's tokens only
with the payer's signature, holds payments for accounts that have not
registered, and releases a held payment only to its recipient. The admin can
change the fee, which the contract caps at 1% (`MAX_FEE_BPS`), the fee
treasury, the invoice pool address, and hand the admin role to a new admin who
must also sign. The admin cannot move held payments or anyone's balance, and
the contract has no upgrade function. CI rebuilds the contract and checks it is
byte-for-byte the code deployed at all three inbox addresses.

Attacked: paying from someone else's account, taking or redirecting a held
payment, forged, swapped and replayed cross-chain messages, attestations with
too few or repeated signers, and admin calls by a non-admin (live and in the
30 contract tests).

**Confidential token** (OpenZeppelin). Keeps balances as encrypted commitments
and checks every proof with its on-chain verifier. Hushfold uses it unchanged.

**Invoice service** (`app/lib/server/pool.ts`). Payments for an invoice go to
the pool account, and the service pays the business by confidential transfer,
so the pool holds the money from payment to payout (20 s in the two-computer
test, 16 s in the proof run). It is trusted to pay out. Its checks:

- a private invoice payment counts only with a note signed by the account that
  sent it;
- a transaction can pay only one invoice, and only the invoice it paid;
- one payout per asset runs at a time, and an invoice is paid out once;
- a business's invoice list is shown only to that business, by signature.

Attacked: pointing someone else's payment at your own invoice, claiming another
invoice's payment, reading another business's invoices, and racing four settle
requests to get one invoice paid out twice (paid out exactly once).

**Fee sponsor** (`app/lib/server/sponsor.ts`). Wraps the user's signed
transaction in a fee bump paid by Hushfold. A fee bump adds only who pays the
fee: it cannot change or authorize anything inside the transaction. The sponsor
pays only for one call to a Hushfold contract function on its list, caps the
fee, refuses transactions that use the sponsor as a source, and limits each
account to 40 transactions a day. If it refuses, the wallet sends the
transaction itself.

Attacked: getting a plain payment, another contract's call, an admin call, a
huge fee, a second operation, an unsigned transaction or a fee bump sponsored;
using the sponsor as the transaction or operation source; going over the daily
allowance; and opening an account that already exists. All 11 refused.

**Receipts** (`/prove`). A receipt proves one payment to the verifier who asked
for it. Attacked: a receipt with one bit changed, and a receipt made for one
verifier checked by another. Both refused.

## Checking it yourself

```sh
cd operator && npm install && npm run verify
```

This checks that the code at each inbox address is this repository's and
re-reads every payment, proof step and attack on chain. It needs no keys.

## Reporting a problem

Open an issue at https://github.com/Shanks-btc/Hushfold/issues. Use testnet
accounts only.
