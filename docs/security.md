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
| Someone given a view key | One account's balance in one asset and the amount of every payment in and out, including future ones | Other accounts or assets; it cannot spend or make any proof |
| Anyone reading a private-pool send | That Hushfold's relay submitted a pool transaction | Who sent it, who received it, the amount |
| Hushfold's pool relay | The pool transactions it relays, which are public anyway | Sender, recipient or amount: they are not in what it signs |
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
- **View keys** are the protocol's viewing key for one account and one token
  (`vk = Poseidon2(VIEWING_KEY, sk, token)`), separate from the spending secret
  `sk`. The View page checks `vk·H` against the public viewing key the account
  registered on chain before showing anything. A view key can't be revoked: an
  account that wants to stop a holder reading must move its money to a new
  account. Codes and links keep the key after the `#`, which browsers don't
  send to servers; `/view` removes it from the address bar after reading it.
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

**Event archive** (`app/lib/server/archive.ts`). Stores the raw events of the
three confidential tokens beyond the RPC's ~7 days. It is not trusted with
balances: archived events go through the RPC decoder, and the SDK refuses a
rebuilt balance that doesn't re-commit to the encrypted balance on chain. Since
each later event re-encrypts the whole balance, a doctored archive can't move a
balance but could alter old history, so the wallet and View page also check
that the decrypted history adds up to the balance. Not caught: an archive that
drops a received and a sent payment of exactly the same amount. Hushfold runs
the archive; while events are still within the RPC's window, `npm run
archive:check` compares the archive with the RPC event for event.

Attacked: spending with a view key alone (no proof can be made), reading one
account with another's view key, a key with a changed secret, and an archive
with one payment changed or left out (balance unchanged, history flagged).

**Private pools** (Stellar Private Payments, `deployments/pools-testnet.json`).
Hushfold deployed the pools with the protocol's own deploy script and its
testnet circuit keys, which come from a four-person trusted setup ceremony: if
all four kept their randomness, they could forge proofs. That is acceptable on
testnet only. The protocol is a reference implementation and not yet audited.
Proofs are Groth16 on BN254, checked by the pool's verifier contract. The pool
admin (Hushfold's deployer account on testnet) can pause deposits, re-point the
allow/block lists and claim pool fees; it cannot move users' notes.

**Pool relay** (`app/lib/server/relay.ts`). Signs only a single `transact` on
Hushfold's pools with the relay as source and sender, a zero or negative
external amount (a transfer or a withdrawal, never a deposit, which would pull
the relay's own tokens), no authorization entry for any address, and a fee of
at most 2 XLM; limits per network address per day and per hour. The proof binds
the recipient and amount, so the relay can't redirect funds; it can only refuse.
Attacked: a deposit with the relay as sender, another sender, a token transfer
from the relay, a 90 XLM fee (all refused); on chain, spending notes twice,
redirecting an unsent withdrawal, raising its amount and flipping a bit of its
proof (refused: `AlreadySpentNullifier`, `WrongExtHash`, `WrongExtHash`,
`InvalidProof`), while the untouched withdrawal went through.

**Claim links** (`app/lib/pool.ts`, `/claim`). A claim link holds a fresh
Stellar keypair made for one payment; the pool keys derived from it receive a
private send (`transferToKeys`), so nothing is registered on chain and the
link's address never appears. The secret is only in the link's fragment (after
`#`), which browsers don't send to servers; the claim page removes it from the
address bar once read. **Anyone who has the link can claim it**, once: whoever
claims first wins, and the nullifier stops a second claim. Until then the
sender can take it back into their own pool (the sender's browser keeps its
links). Claims go through the same relay, with the same checks. A claim to a
public address is a withdrawal, so that address and the amount are public; a
claim into the claimer's own pool is a private send. Checked end to end on the
live site, including a damaged link, an unfunded payout address, a second claim
and a link taken back (`npm run links`, [docs/link-check.json](link-check.json)).

**Pool receipts** (`/verify`, `proveNote` and `checkPoolReceipt` in
`app/lib/pool.ts`). Stellar Private Payments' selective disclosure: a Groth16
proof that the prover owns one unspent note and its amount, bound to the
checker's name, purpose and a fresh nonce from their request code. The
verifying-key hash is pinned in the app from the protocol's published table,
never taken from the receipt. The checker sees the note's amount and nullifier,
so they can later see when it is spent; nothing else of the prover's. Anyone
holding a receipt can show it, so the page checks it names this checker's own
request. Its keys come from the same small trusted setup as the pool's.

**Wallets** (`app/lib/wallets.ts`). Connected through Stellar Wallets Kit,
limited to wallets that can sign SEP-53 messages (Freighter, xBull, LOBSTR,
Hana), because keys are derived from that signature. Every message signature a
wallet returns is verified against the SEP-53 payload and the account before
keys are derived; a wallet that signs anything else is refused.

**Bootnode** (`app/app/api/bootnode/`). Serves archived pool events older than
five days before the archive's tip, then hands over to the RPC (-32002). Like
any bootnode it could withhold events; it can't create a spendable note,
because spending needs a proof against the pool's on-chain Merkle root.

**Pool keys and notes.** Derived from a SEP-53 signature by the user's wallet,
kept in the SDK's encrypted database in the browser (OPFS); the database's
random key is in localStorage. Notes are rebuilt from the chain on any device.

**Proofs in the browser.** Each proof is checked locally with its circuit's
verification key before it is sent; a proof that fails is never sent. The
token's verifier contract checks it again on chain.

**Receipts** (`/prove`). A receipt proves one payment to the verifier who asked
for it. Attacked: a receipt with one bit changed, and a receipt made for one
verifier checked by another. Both refused.

## Checking it yourself

```sh
cd operator && npm install && npm run verify
```

This checks that the code at each inbox address is this repository's and
re-reads every payment, proof step and attack on chain. It needs no keys.
`npm run pool`, `npm run pool:bench` and `npm run attack:pool` run and attack the
private pools on the live site. `npm run viewkey`, `npm run archive:check` and `npm run attack:viewkey` check
view keys and the archive against testnet, and `npm run browser` runs the
whole wallet in three browsers on the live site (needs Chrome).

## Reporting a problem

Open an issue at https://github.com/Shanks-btc/Hushfold/issues. Use testnet
accounts only.
