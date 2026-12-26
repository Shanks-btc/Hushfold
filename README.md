# Hushfold

*The privacy-focused confidential wallet for Stellar.*

[![test](https://github.com/Shanks-btc/Hushfold/actions/workflows/test.yml/badge.svg)](https://github.com/Shanks-btc/Hushfold/actions/workflows/test.yml)

**Hushfold keeps your balances and payment amounts hidden from everyone but you and the people you choose, and its private pool hides who you pay.**

On Stellar, every balance is public: anyone with your address can see what you
hold and every payment you receive. Hushfold keeps your money **sealed** and
lets you decide who sees what. It works in four steps, plus a private pool:

| | What you do | What the chain shows |
|---|---|---|
| **1. Hold** | Keep USDC, EURC and XLM in sealed balances. Hide what you already hold in one click. Your full history, decrypted in your browser, adds up to your balance, and downloads as a statement | Encrypted commitments, never your balance |
| **2. Receive** | Get paid to your address, from another chain (Circle CCTP), before you have signed up, or by an invoice that does not name you | The payment going in; nothing after it |
| **3. Send** | Send privately, pay an invoice, withdraw. Proofs are made and checked in your browser, with a receipt showing each one, and Hushfold pays the network fee, so you need no XLM | Who sent to whom, never the amount |
| **4. Prove** | Show one payment to one person with a receipt. Give someone you choose a **view key**: it reads your balance and every payment, and can never spend | Nothing more |
| **+ Pool** | Move XLM or USDC into Hushfold's **private pool** and pay anyone by their Stellar address, or by a **claim link** that needs no account. Prove one note you hold to one person with a **pool receipt**. Groth16 zero-knowledge proofs, made in your browser and verified on chain; Hushfold's relay sends the payment | Only that Hushfold's relay sent a pool transaction: not you, not them, not the amount |

**Live:** [hushfold.vercel.app](https://hushfold.vercel.app) · **Demo:** [2-minute video](https://www.youtube.com/watch?v=ZJg7Tup8cKA) (recorded before the pool and view keys) · **Docs:** [hushfold.vercel.app/docs](https://hushfold.vercel.app/docs) · **Repository:** [Shanks-btc/Hushfold](https://github.com/Shanks-btc/Hushfold)

**What that looks like:** we made 50 confidential payments on Stellar testnet
with random amounts and searched everything the network stores about each one.
The amount was in **0 of 50**. The recipient decrypted the exact amount in
**50 of 50**, the auditor key the accounts registered with (id 1, the default) read **50 of 50**, and a random key
read **0 of 50**. Every Hushfold flow, from a first payment to a receipt for
one payment, has run on the deployed contracts:
[12 of 12 steps, each with its transaction](#proof-every-flow-on-the-deployed-contracts).

**And the private pool:** 20 private sends with random amounts through the live
site. The sender's address was in **0 of 20** transactions, the recipient's in
**0 of 20**, the amount in **0 of 20**; all 20 were submitted by Hushfold's
relay, and the recipient's balance matched to the unit
([`pool-XLM-2026-12-26T18-03-23-559Z.json`](bench/results/pool-XLM-2026-12-26T18-03-23-559Z.json),
re-checked by `npm run verify`).

![Hushfold landing page: the confidential wallet for Stellar](docs/screenshots/landing.png)

| Hold | Receive | Send | Prove |
|---|---|---|---|
| ![Hold: 10 XLM hidden, Network fee paid by Hushfold](docs/screenshots/wallet-1-hold.jpg) | ![Receive: payment link, invoice created and paid out](docs/screenshots/wallet-2-receive.jpg) | ![Send: 1 XLM paid privately, the amount is hidden on chain](docs/screenshots/wallet-3-send.jpg) | ![Prove: a receipt checked, Verified](docs/screenshots/wallet-4-prove.jpg) |
| 10 XLM sealed; Hushfold paid the fee | An invoice, paid out to the business | 1 XLM sent; no amount on chain | A receipt for one payment, verified |

## Judges: start here

| Path | Time | You need |
|---|---|---|
| [**Watch the 2-minute demo**](https://www.youtube.com/watch?v=ZJg7Tup8cKA): Hold, Receive, Send, Prove on the live site, then the checks (recorded before the private pool and view keys; the rows below cover those) | 2 minutes | Nothing |
| [**hushfold.vercel.app**](https://hushfold.vercel.app): open the app, press "Use a test account", pick XLM, register, hide, send privately, pay an invoice, prove one payment with a receipt, withdraw | 3 minutes | Nothing. The site makes a funded testnet account in your browser |
| [Proof table](#proof-every-flow-on-the-deployed-contracts): open any step's transaction on the explorer | 1 minute | Nothing |
| [A private payment on the explorer](https://stellar.expert/explorer/testnet/tx/c27adefd6352bb13686adcdffcec3e371ccf4a79fe5d35cbb25d3ddad7fd0db0): 1.2345678 XLM sent; the page shows who, when and the fee, and the amount is not there | 1 minute | Nothing |
| [**Private pool**](https://hushfold.vercel.app/pool): in the app, **Pool** → register your pool keys, *Move in* 5 XLM, *Send privately* to a second browser's address, then *Withdraw* there | 4 minutes | Nothing. After the send, the app reads the transaction back from the chain: the source is Hushfold's relay, and neither address nor the amount is in it. The proof card says Groth16 |
| [**Claim a payment by link**](https://hushfold.vercel.app/pool): Pool → *Send privately* → *As a link*, then open the link in a browser with no wallet and claim it to any address | 3 minutes | Nothing. Or run `npm run links` in `operator/`: link made, claimed by a browser with no wallet, claimed twice, damaged, taken back, claimed into another pool ([last run](docs/link-check.json): 18 of 18) |
| `cd operator && npm install && npm run pool` | 8 minutes | Node 22 and Chrome. Three browsers on the live site: both pools (XLM and USDC), relayed sends checked on Horizon, a withdrawal, and the same wallet opened on another device ([last run](docs/pool-check.json): 17 of 17) |
| [**Open a view key**](https://hushfold.vercel.app/view): in the app, Prove → *Share a view key*, then open it on `/view` in another browser with no wallet | 2 minutes | Nothing. You see the balance and every payment; change one character, or use it for another account, and it is refused |
| [We attacked it](#we-attacked-it-first): 36 attacks on the contracts, the invoice service, the fee sponsor, view keys, the event archive, the private pools and their relay, with the refused transactions | 2 minutes | Nothing |
| `git clone https://github.com/Shanks-btc/Hushfold && cd Hushfold/operator && npm install && npm run verify` | 3 minutes | Node 22. Checks that the code running at each inbox address is this repository's, re-reads every payment, proof step and attack on chain |
| `cd operator && npm install && npm run browser` | 6 minutes | Node 22 and Chrome. Three browsers on the live site: register, hide, send privately with proof receipts, a statement that adds up, a view key opened in a third browser with no wallet, three forged view keys refused, and a receipt for one payment checked there ([last run](docs/browser-check.json)) |
| `npm run hushfold -- new`, then `register`, `hide`, `send`, `balance` (in `operator/`) | 5 minutes | Node 22. The same wallet from the command line: [commands](#use-it-from-the-command-line) |
| `cd app && npm install && npm run dev` | 5 minutes | Node 22. The app on localhost:3000; it can make you a funded test account, no wallet needed |

### For the judges

| Judged on | Where to see it |
|---|---|
| **Working product** (30) | [Proof](#proof-every-flow-on-the-deployed-contracts): 12 flows run against the live site (its invoice service and fee sponsor) and the deployed inboxes, each with its transaction, re-checked by `npm run verify`. 36 attacks, all refused, including spending pool notes twice, redirecting a withdrawal and a forged Groth16 proof. The private pool on the live site: 17 of 17 checks ([docs/pool-check.json](docs/pool-check.json)); claim links, 18 of 18 ([docs/link-check.json](docs/link-check.json)); pool receipts, 10 of 10 ([docs/receipt-check.json](docs/receipt-check.json)). A three-browser run on the live site: view key shared and opened, statements that add up, proof receipts, a receipt checked, 16 of 16 checks ([docs/browser-check.json](docs/browser-check.json)). On the live site: register, pay, private send and withdraw with proofs made in the browser ([22 Dec run](docs/testnet-evidence.md#live-site-hushfoldvercelapp-2026-12-22)), hiding money with Hushfold paying the fee ([24 Dec run](docs/testnet-evidence.md#fee-sponsor-on-the-live-site-2026-12-24)), and every step between two computers ([25 Dec run](docs/testnet-evidence.md#two-computers-on-the-live-site-2026-12-25)) |
| **Innovation** (25) | Real Groth16 zero-knowledge proofs (BN254) made in the browser and verified on chain by Hushfold's own private pools, with a relay so a private payment names neither side, and claim links that pay someone with no account at all; Circle's cross-chain USDC minted straight into a confidential balance in one Stellar transaction; payments to people who have not signed up; a wallet you can use with 0 XLM, because Hushfold pays the network fee; invoice payments that do not name the business; a receipt that proves one payment and nothing else; a view key that reads one account without being able to spend, checked against the chain before it opens; balances and history that outlive the RPC's 7-day window. [What it uses from Stellar](#what-it-uses-from-stellar) |
| **Market fit** (25) | [Who it is for](#who-it-is-for): measured on mainnet, most USDC payments on Stellar go to accounts paid by several payers, each able to see the others. Each business can register its own auditor key, so only the holder of that key can read its books, or share a view key and a CSV statement with whoever needs them. The private pool also hides who pays whom |
| **Code quality** (20) | [CI on every push](https://github.com/Shanks-btc/Hushfold/actions/workflows/test.yml), which rebuilds the contract and checks it is byte-for-byte the code deployed on all three inboxes; 30 contract tests, 20 of which check that something is refused; 0 clippy warnings; [36 attacks](#we-attacked-it-first); [what we found and fixed](#what-we-found-building-it); one command re-checks every claim on this page |

## Proof: every flow on the deployed contracts

`npm run proof` creates fresh testnet accounts and runs every flow against
the deployed inbox. The table below is written from its result file by
`scripts/readme-blocks.mjs`.

<!-- proof:start (written by scripts/readme-blocks.mjs; do not edit by hand) -->
Run on 2026-12-24 against the deployed XLM inbox [`CAXBVB2H…`](https://stellar.expert/explorer/testnet/contract/CAXBVB2HX6PYPVB7CRYJW4GR3SQVWP3HWFLCUZ6STLRHWA4BK2NK4N7B), with fresh accounts, through the live invoice service and fee sponsor at [hushfold.vercel.app](https://hushfold.vercel.app) ([`proof-XLM-2026-12-24T13-08-16-927Z.json`](bench/results/proof-XLM-2026-12-24T13-08-16-927Z.json)). **12 of 12 steps passed.**

| Step | What ran | Result | Transaction |
|---|---|---|---|
| Pay a registered business | inbox.pay 1 XLM | landed in the business's confidential balance | [`67094f51`](https://stellar.expert/explorer/testnet/tx/67094f5104fca4a232cc0b3c9a4f2680b3c5e4b385df3e43802075bfc8716d07) |
| Pay someone not signed up yet | inbox.pay 0.5 XLM to an unregistered account | held by the inbox for them | [`355c115b`](https://stellar.expert/explorer/testnet/tx/355c115bf8595c1fcd9da328a0e63490802ae22fd0f047c611799715f37ffb10) |
| They sign up, the held payment moves in | register (proof made locally), then claim called by someone else | registered ([`3cae30fe`](https://stellar.expert/explorer/testnet/tx/3cae30fec8c82df2ce3607c04213da500bc8750fe1bdf5c55c5b2453eb394df0)); their decrypted balance is 0.49875 XLM | [`95c49def`](https://stellar.expert/explorer/testnet/tx/95c49def233562480b5081682881b1e0079eda0bd097565ede82010da3fe852b) |
| Pay an invoice from a public balance | pay_invoice 2 XLM; the pool service pays the business | business address in the payment: no; paid out by confidential transfer 16 s after the payment ([`9642eee9`](https://stellar.expert/explorer/testnet/tx/9642eee9bd2eff5c81c837c118679bef9220fde73e2597eb083d7271bab84333)) | [`b3def6c0`](https://stellar.expert/explorer/testnet/tx/b3def6c0ba2db107b9f34a52493e9a12a06d426477aafc362b4afbde51a1923c) |
| Hide your own money | deposit 5 XLM from the account's public balance into its hidden balance, then make it spendable | the deposit ([`f5939162`](https://stellar.expert/explorer/testnet/tx/f59391623a9f081943738ce72956959e3d4c488efe05e2ceccfefd0d7876f568)) shows the 5 XLM moved in, as it must; the decrypted spendable balance is 5 XLM | [`e2b88f81`](https://stellar.expert/explorer/testnet/tx/e2b88f817c4d90933797193deba1d5bc10a1944da7e01117fc239119ce841b01) |
| Send privately | confidential transfer of 1.2345678 XLM, proof made locally | amount found in the transaction: no; sender's new balance found: no | [`90a3ece1`](https://stellar.expert/explorer/testnet/tx/90a3ece1520b24035008ae4716387a5a9df79d198a529b1f36ed516452997776) |
| Pay an invoice from a hidden balance | confidential transfer of 0.75 XLM to the pool, plus a signed note to the pool service | amount, invoice or business in the payment: none; business paid by confidential transfer 10 s after the payment ([`013d79d5`](https://stellar.expert/explorer/testnet/tx/013d79d530e3c8e8cc33e1ffed2f80cdff79d0619e73d41f8d3735173f5e0b92)) | [`66f5c500`](https://stellar.expert/explorer/testnet/tx/66f5c500c49f3df3b22b8b0b0311557a72e1c842924b7201149d0ecf90a09ab4) |
| Withdraw to a public balance | confidential withdraw of 0.5 XLM | the amount withdrawn is public, as it must be; the balance left found in the transaction: no | [`9be15d8e`](https://stellar.expert/explorer/testnet/tx/9be15d8e09f39244ec94de65a107d97ca8b6b3c1ddec455a816ef519c7b14eec) |
| Prove one payment with a receipt | the business proves the private send's amount to one verifier | verifier with no account confirmed 1.2345678 XLM for this one payment | [`90a3ece1`](https://stellar.expert/explorer/testnet/tx/90a3ece1520b24035008ae4716387a5a9df79d198a529b1f36ed516452997776) |
| The business's auditor reads it | auditor key for auditor id 1, then a random key | auditor key: 1.2345678 XLM; random key: cannot read | [`90a3ece1`](https://stellar.expert/explorer/testnet/tx/90a3ece1520b24035008ae4716387a5a9df79d198a529b1f36ed516452997776) |
| Take a held payment out as plain tokens | pay 0.4 to an account that never registers, which then calls withdraw_pending | the transaction pays out 0.399 XLM as a plain payment (held by [`b6eb7ce2`](https://stellar.expert/explorer/testnet/tx/b6eb7ce2856d7e0bec6444673fd9998c4ded0b0274defc233f7bb7a9163f32d5)) | [`69c7a690`](https://stellar.expert/explorer/testnet/tx/69c7a6901082829ea72281a01ee395314279e004e550eedf4f78df250545515b) |
| Use it with no XLM | the service opens a new account with 0 XLM; it registers, is paid 2 XLM through the inbox, makes it spendable and sends 0.5 privately | XLM in the account: 0.0000000 before, 0.0000000 after; register, merge and private send fees paid by the Hushfold sponsor | [`83aa8ff1`](https://stellar.expert/explorer/testnet/tx/83aa8ff1fd661a9fb1beab35e1bc25dd4cfc48919387678d275e26687f726217) |
<!-- proof:end -->

## Who it is for

A freelancer or small business paid in USDC or EURC on Stellar. Today every
client, competitor and stranger can open their address on an explorer and
read what they earn, who pays them and what they hold. They need to be paid
by anyone, without the payer installing anything, and to show a client, an
auditor or a tax office exactly what they must, and no more. Some also need to
keep who they pay to themselves: that is what the private pool is for.

<!-- market:start (written by scripts/readme-blocks.mjs; do not edit by hand) -->
Measured on Stellar mainnet, read-only, by `scripts/market-sample.mjs` ([`market-2026-12-24T00-24-26-063Z.json`](bench/results/market-2026-12-24T00-24-26-063Z.json)): the 20,001 most recent USDC payments ($7,843,106, 2026-12-23 21:12 to 2026-12-24 00:22 UTC).

| Measure | Result |
|---|---|
| Payments that went to accounts paid by 2 or more different payers | **64.4%** (to 107 accounts) |
| Share of the money | 54.3% |
| Payments to accounts paid by 5 or more payers | 57.2% (to 31 accounts) |
| Middle payment size | $17.72 |

Each of those payers can open the account it paid and read every other payment, payer and amount. These collecting accounts include businesses, exchanges and payment services.
<!-- market:end -->

## How the wallet works: Hold, Receive, Send, Prove

Under the wallet: OpenZeppelin Confidential Tokens keep each asset's
balances encrypted on chain; Hushfold's inbox contract (one per asset,
`contracts/hushfold-inbox`) seals incoming payments; small services on
Vercel pay invoices and network fees and archive events. The private pool,
which also hides who pays whom, has [its own section](#the-private-pool-hide-who-you-pay).

### 1. Hold: your balance, sealed

Balances are encrypted commitments. Your wallet derives your confidential keys
from your wallet's signature and decrypts the numbers in your browser; there
is no Hushfold account and the site holds no keys.

**Hide what you already hold.** USDC, EURC or XLM in your normal Stellar
balance moves into your sealed balance in one click (a deposit into the
confidential token, then a merge). The amount moved in is public; the balance
after it is not.

### 2. Receive: paid straight into it

- **To your address.** `pay(from, to, amount)` takes USDC, EURC or XLM and
  deposits it into the recipient's confidential balance in the same
  transaction. Fee 0.25%, capped at 1% by the contract.
- **From another chain (USDC).** The sender burns USDC with Circle CCTP V2,
  with a hook naming an account or an invoice. `relay(message, attestation)`
  mints and deposits in one Stellar transaction. Tested from Arc testnet on
  today's USDC inbox: 0.5 USDC burned on Arc, 0.49875 USDC decrypted by the
  recipient on Stellar ([`8d3e6557`](https://stellar.expert/explorer/testnet/tx/8d3e655799fd4b1ef7f9e6994ea6edcf5a14b6ff281be491a8b992f1e11e4db8)).
- **Before you sign up.** The inbox holds the payment. Once you register,
  anyone can `claim` it into your confidential balance, or you can
  `withdraw_pending` it as plain tokens.
- **With an invoice that names no one.** `pay_invoice(from, invoice, amount)`
  pays an opaque invoice id to a shared pool account, and the invoice service
  pays the business by confidential transfer. The payer's transaction never
  names the business (the payout does name it as recipient, with the amount
  hidden).

The invoice service runs as Vercel functions (`app/lib/server/pool.ts`,
`app/app/api/`). It does not poll: right after paying, the payer's app tells it
which transaction paid; it checks that transaction on chain and pays the
business at once (15 s from payment to payout in the proof run). The business's
invoice page asks again when it opens, and a daily job sweeps anything left.
Invoices and the pool's own confidential balance state live in a Redis store
(Upstash); a lock lets only one payout per asset run at a time.

### 3. Send: the amount stays hidden

**Send privately** to another member, **pay an invoice from your sealed
balance** (the chain shows only "this account paid the pool"), or **withdraw**
to your public balance (the amount out is public, what is left is not). Each
one is proved in your browser and checked by the confidential token's on-chain
verifier.

**No XLM needed: Hushfold pays the network fee** (`app/lib/server/sponsor.ts`).
You sign your transaction as usual; the app sends it to `/api/sponsor`, which
wraps it in a fee-bump transaction paid by Hushfold's sponsor account. A fee
bump only adds who pays: it cannot change or authorize anything in your
transaction. The sponsor pays only for one call to a Hushfold contract
(register, deposit, merge, private send, withdraw, pay, pay an invoice, claim),
caps the fee, and limits each account to 40 a day. It can also open a new
account with its reserve sponsored, so a user starts with 0 XLM. In the proof
run, such an account registered, was paid 2 XLM, and sent privately with
0 XLM before and after. If the sponsor refuses, the wallet sends the
transaction itself and you pay the fee as before.

**History that adds up, and a statement.** The wallet decrypts every event
since you registered, in your browser, and shows that money in minus money
out equals your sealed balance exactly. *Statement (CSV)* downloads it, with
dates, counterparties, decrypted amounts, the running balance and each
transaction hash.

**History that outlives the RPC.** A Stellar RPC node keeps about 7 days of
contract events, and a confidential balance is rebuilt from every event since
registration, so after a week a wallet would come up with the wrong balance.
Hushfold archives the raw events of its three tokens (`/api/archive`, filled
by a daily Vercel cron, an hourly GitHub job and on every read) and hands them
to the SDK as its indexer. Archived events go through the same decoder as RPC
events, so they decode identically, and a balance rebuilt from them must still
re-commit to the encrypted balance on chain. A doctored archive can't change a
balance; if it changes or drops a payment, the history stops adding up, and the
wallet and View page say so (`npm run archive:check`, `npm run attack:viewkey`).

### 4. Prove: one payment, or the whole account read-only

**A receipt for one payment.** A client or tax office makes a request; you
answer with a receipt that proves one payment's amount to them alone. They
check it without an account (`/prove`); your balance and other payments stay
sealed. A receipt with one character changed is refused.

**A view key, for the people you choose.** The Confidential Tokens protocol gives
every account a viewing key per token, separate from its spending secret.
*Share a view key* (Prove page) hands it over as one code or link for one
account and one asset. Whoever opens it on `/view`, with no wallet, sees the
balance, every payment with its amount, whether they add up, and can download
the statement. Before showing anything, the page checks the key against the
public viewing key the account registered on chain, so a key for another
account, or a changed one, is refused. A view key can't make a proof, so it
can't spend: on testnet, a transfer proof built from a view key alone is
refused (`npm run viewkey`). It can't be taken back either: it keeps reading
new payments, so the app asks you to confirm before showing it.

**Proofs you can see.** Every proof made in the browser (registering, a
private send, a withdrawal, a receipt) is checked in the browser with its
verification key before it is sent, and a proof receipt shows what it proved,
how long it took and its size (about 3 s and 14.3 KB for a private send on a
laptop). A proof that fails the local check is never sent.

| A proof receipt after a private send | Sharing a view key | Someone opens it, no wallet |
|---|---|---|
| ![Proof made in your browser: 2.3 s, 14.3 KB, checked here](docs/screenshots/check-1-send-proof.png) | ![Your XLM view key, shown after confirming](docs/screenshots/check-3-share-view-key.png) | ![View key checked: balance 1.7654322 XLM, payments add up](docs/screenshots/check-4-view-key-opened.png) |

**Your auditor, your key.** A business can register its own auditor key
(`/auditor`) and pick it when it registers. Then only the holder of that key reads
its books, and Hushfold, other businesses and the public cannot. An account
that keeps the default auditor (id 1) can be read by Hushfold's operator key;
that default is the key used in the measurements and the proof run on this page.

### What is public and what is sealed

| Step | Public | Sealed |
|---|---|---|
| Hide your own money | account and amount moved in | the balance after it |
| Pay an account from a public balance | payer, recipient, amount of this payment | the recipient's balance and everything after |
| Pay an invoice from a public balance | payer, amount paid in, invoice id | which business, how much the pool paid it |
| Pay an invoice from a sealed balance | that the payer paid the pool | amount, invoice, business |
| Send privately | sender and recipient | amount, both balances |
| Share a view key | nothing: it is handed over off chain | everything, except to the holder of the key |
| Withdraw | account and amount | the balance left |
| Send privately through the pool | that Hushfold's relay sent a pool transaction | sender, recipient, amount |

## The private pool: hide who you pay

The sealed balance hides **how much**; anyone can still see that account A paid
account B. The private pool hides **who** as well. It is Nethermind's
[Stellar Private Payments](https://github.com/NethermindEth/stellar-private-payments)
(Apache-2.0 SDK, v0.5.0), deployed by Hushfold on testnet as its own pools for
XLM and USDC ([`deployments/pools-testnet.json`](deployments/pools-testnet.json)),
inside the same wallet.

- **Real zero-knowledge proofs, verified on chain.** Each pool transaction
  carries a **Groth16** proof on the **BN254** curve, made in your browser (a
  worker thread) and checked on chain by the pool's verifier contract with
  Soroban's BN254 host functions. (BLS12-381 is what SDF's earlier
  privacy-pools prototype used; this protocol uses BN254.) The proof shows you
  own the notes you spend, that they weren't spent before (nullifiers), that
  they are in the pool's Merkle tree, and that nothing is created from nothing.
- **The relay hides both addresses.** A pool `transact` needs a signature only
  from its `sender`, whose tokens it pulls only for a deposit. So Hushfold's
  relay ([`app/lib/server/relay.ts`](app/lib/server/relay.ts)) is the sender of
  private sends and withdrawals and pays their network fee. It signs only a
  `transact` on Hushfold's pools with itself as sender and source, no deposit,
  no authorization for any address, and a capped fee. It can't change where the
  money goes: the proof binds the recipient and amount (ext-data hash).
- **Pay by Stellar address.** Registering your pool keys once (a proof of key
  ownership) puts them in the pool's public key registry, so others can send to
  your G-address.
- **Prove one pool note, and nothing else.** The person checking makes a request
  code at [`/verify`](https://hushfold.vercel.app/verify), with no wallet. You
  answer from a note on the Pool page: a Groth16 selective-disclosure proof that
  you own that unspent note and its amount, bound to their name and a fresh
  nonce. They check the proof against the protocol's published key (pinned in
  the app, never read from the receipt), that the pool root is on chain, and
  whether the note has been spent since. Tested on the live site: verified for
  the right request; refused with the name changed, one proof character changed,
  or against a newer request; after the note was spent it still verified as past
  ownership and said so ([`npm run receipts`](operator/src/receipt-check.ts),
  [result](docs/receipt-check.json): 10 of 10).
- **Or pay anyone by link.** *Send privately → As a link* sends the money
  privately to fresh keys made for that one payment and gives you a link. Whoever
  opens it, with no account and no wallet, claims it to any Stellar address or
  into their own pool, through the relay. Nothing is registered on chain and the
  link's secret stays after the `#`, which browsers don't send to servers.
  Anyone with the link can claim it once; until then the sender can take it back.
  Tested on the live site: a browser with no wallet claimed 2 XLM to a fresh
  address, which received exactly the 1.99 XLM the page showed; a second claim, a
  damaged link and an unfunded payout address were refused
  ([`npm run links`](operator/src/link-check.ts), [result](docs/link-check.json)).
- **Your keys come from your wallet.** The pool keys are derived from a SEP-53
  signature by your own wallet, so the same wallet on another device finds the
  same notes on chain (tested: `/device` shows a test account's key, the connect
  screen imports it, and the fresh browser shows the same pool balance).
- **History beyond the RPC's 7 days.** Pool wallets rebuild their notes from
  every pool event since deployment. `/api/bootnode` serves them from
  Hushfold's archive in the JSON-RPC shape the SDK expects and hands over to
  the RPC for the last 5 days. Tested with an RPC that keeps only 60 ledgers: a
  fresh browser rebuilt its note through the bootnode; without it, sync failed
  ([`operator/bootnode-check`](operator/bootnode-check), [result](docs/bootnode-check.json)).

What is public: a **deposit** (your account and the amount), and a
**withdrawal** (the amount and the receiving address), as for any pool. A
private send shows only that the relay submitted a pool transaction.

| Step (live site, 26 Dec) | What the chain shows | Transaction |
|---|---|---|
| A moves 5 XLM into the pool | A's account and 5 XLM in | [`5d78a947`](https://stellar.expert/explorer/testnet/tx/5d78a9474575ae98287f781413b48950e48c4ddf5bb657760376403ce18c889a) |
| A sends 2 XLM to B privately | source: Hushfold's relay; A's address, B's address and the amount: not in it | [`ecfbd8fd`](https://stellar.expert/explorer/testnet/tx/ecfbd8fd1040cd010f26b93158c718db348336628fd869537ef964e73dbda41c) |
| B withdraws 1 XLM | relay as source; 1 XLM to B's address | [`5737108a`](https://stellar.expert/explorer/testnet/tx/5737108a2cc9faeeb6984b5ea6894d8fe88dcd644aa0cfd13a794791aff21152) |
| A moves 5 USDC in, sends 2 USDC to B privately, B withdraws 1 | as above | [`61fb35b9`](https://stellar.expert/explorer/testnet/tx/61fb35b922fbef15851620f345c5db069d4355b3d2362b83f62561248a504fe3), [`38359911`](https://stellar.expert/explorer/testnet/tx/383599114d9fdc4d03dbd437292d7a85760239c1a5728f78f33237b72267c08e), [`77850401`](https://stellar.expert/explorer/testnet/tx/778504010535d30d34791eed9da3186074aee9ee2af2b4ca664a43754fd18ff5) |

| Move in | Send privately, checked on chain | Withdraw | Same wallet, another device |
|---|---|---|---|
| ![Moving 5 XLM into the pool, with a Groth16 proof card](docs/screenshots/pool-1-deposit.png) | ![2 XLM sent privately; the app checks the source is the relay and neither address nor the amount is in the transaction](docs/screenshots/pool-2-send.png) | ![1 XLM withdrawn through the relay](docs/screenshots/pool-3-withdraw.png) | ![The same pool balance in a fresh browser](docs/screenshots/pool-4-other-device.png) |

| A claim link, made | Opened with no wallet | Claimed to an address | Connect a wallet |
|---|---|---|---|
| ![2 XLM sent privately into a link; the app checks that neither address nor the amount is on chain](docs/screenshots/link-1-made.png) | ![2 XLM waiting, found with the keys in the link](docs/screenshots/link-2-opened.png) | ![1.99 XLM sent to a fresh address; the link reads as claimed](docs/screenshots/link-3-claimed.png) | ![Freighter, xBull, LOBSTR and Hana through Stellar Wallets Kit](docs/screenshots/link-5-picker.png) |

Know before relying on it: Stellar Private Payments is a reference
implementation, not yet audited; its circuit keys come from a small trusted
setup ceremony (four contributors), which is fine for testnet, not for real
value. The relay can refuse to relay (then you can't send privately from this
app), but it can't take or redirect money. Your pool keys and notes live in an
encrypted database in your browser; its random key is kept in the browser's
storage like the wallet's other keys, and losing it costs nothing, because the
notes come back from the chain.

## Use it from the command line

The same wallet, without a browser (`operator/src/cli.ts`). Every command
below was run on testnet; the full run, with transactions, is in
[`docs/cli-run.md`](docs/cli-run.md).

```sh
cd operator && npm install
npm run hushfold -- new                          # testnet account, funded, USDC/EURC trustlines
npm run hushfold -- register --asset XLM         # open a sealed balance (proof made locally)
npm run hushfold -- hide 20 --asset XLM          # public -> hidden, spendable at once
npm run hushfold -- send G... 3.5 --asset XLM    # private send: amount hidden on chain
npm run hushfold -- balance                      # public and sealed balances, decrypted here
npm run hushfold -- withdraw 1 --asset XLM       # hidden -> public
npm run hushfold -- pay G... 2 --asset XLM       # pay anyone through the inbox
npm run hushfold -- request                      # (verifier) ask for a receipt
npm run hushfold -- receipt <tx> <request>       # prove one payment you received
npm run hushfold -- check <receipt>              # (verifier) check it against the chain
```

Add `--wallet name` to keep several wallets. Request and receipt codes use the
same format as the web app's Prove page.

## What it uses from Stellar

| Stellar part | What Hushfold does with it | Where |
|---|---|---|
| Soroban contracts | One inbox contract per asset: pay, hold, claim, invoices, cross-chain relay | `contracts/hushfold-inbox/src/lib.rs` |
| Stellar Asset Contracts | USDC, EURC and native XLM moved by the inbox through the token interface | `lib.rs` |
| Contract authorisation (`require_auth`, `authorize_as_current_contract`) | The payer signs once; the inbox then deposits into the confidential token itself, in the same transaction | `lib.rs` |
| OpenZeppelin Confidential Tokens | Balances kept as encrypted commitments, proofs checked by the on-chain verifier, an encrypted copy of each transfer for each side's auditor | our tokens and auditor registry, `deployments/testnet.json` |
| Stellar Private Payments (Groth16 on BN254, Soroban's BN254 host functions) | The private pools for XLM and USDC, their verifier, trees and key registry; proofs made in the browser by the SDK | `deployments/pools-testnet.json`, `app/lib/pool.ts`, `/pool` |
| Confidential Tokens viewing keys | View keys: one account, one asset, read-only; checked against the public viewing key the account registered on chain | `app/lib/viewkey.ts`, `/view` |
| Circle CCTP V2 on Stellar | `CctpForwarder.mint_and_forward` mints to the inbox; `MessageTransmitter.is_nonce_used` tells the inbox whether someone minted first | `lib.rs`, `src/message.rs` |
| Soroban crypto (`keccak256`, `secp256k1_recover`) | The inbox checks Circle's attester signatures itself, so a mint made by someone else still reaches the right payee | `src/attest.rs` |
| Contract events (`getEvents`) | Wallets rebuild confidential balances and pool notes, and the invoice service finds invoice payments, from events; archived beyond the RPC's 7 days | `app/lib/wallet.ts`, `app/lib/server/pool.ts`, `app/lib/server/archive.ts` |
| SEP-53 message signing | Confidential keys and pool keys derived from the wallet's signature; signed notes to the invoice service | `app/lib/signers.ts`, `app/lib/server/pool.ts` |
| Fee-bump transactions | Hushfold's sponsor pays network fees, so a wallet works with 0 XLM | `app/lib/server/sponsor.ts` |
| Stellar Wallets Kit | Connect Freighter, xBull, LOBSTR or Hana: the wallets that can sign the SEP-53 message keys come from; each signature is checked before use | `app/lib/wallets.ts` |
| Friendbot | Get a funded test account in one click; open the same test account on another device | `app/lib/signers.ts`, `/device` |

## Measured

<!-- measured:start (written by scripts/readme-blocks.mjs; do not edit by hand) -->
50 confidential XLM payments on Stellar testnet with random amounts, 2026-12-22 ([`XLM-2026-12-22T16-16-14-971Z.json`](bench/results/XLM-2026-12-22T16-16-14-971Z.json)). For each one, everything the network stores about the transaction (raw XDR read as i128 and as 64-bit integers both ways, plus the RPC's decoded JSON as text) was searched for the amount and for the sender's new balance.

| Measure | Result |
|---|---|
| Payments where the amount appears anywhere in the transaction | **0 of 50** |
| Payments where the sender's new balance appears | **0 of 50** |
| Decrypted to the exact amount by the recipient | **50 of 50** |
| Readable with the auditor key (id 1, the default) | **50 of 50** |
| Readable with a random key | **0 of 50** |
| Proof time, middle value (Node, 2 CPU cores) | 2.57 s |
| Submit time, middle value | 2.21 s |
| Network fee, middle value | 0.0102 XLM |
<!-- measured:end -->

This measures what the chain stores. OpenZeppelin is moving its verifier to
full zero-knowledge proofs.

The leak scanner is checked both ways: on a public payment it finds the
amount; on the confidential ones it finds nothing. In a headless browser
(2 CPU cores), registering took 4.9 s, a private send 8.5 s and a withdrawal
4.9 s, each including submission ([evidence](docs/testnet-evidence.md)).

Testnet rent is far above mainnet's today: `scripts/fee-compare.mjs`
simulates the same new 224-byte entry on both, **15.25 XLM on testnet and
0.044 XLM on mainnet** (2026-12-22). So the first payment to a new account
costs tens of testnet XLM; later payments cost about 0.01 XLM.

## We attacked it first

<!-- attacks:start (written by scripts/readme-blocks.mjs; do not edit by hand) -->
**36 of 36 refused.** Each was run for real against the testnet contracts, the invoice service, the private pools and their relay (`npm run attack`, `attack:viewkey`, `attack:pool`).

| Attack | How | Result on testnet | Also attacked by |
|---|---|---|---|
| Pay out of someone else's account | attacker signs inbox.pay(from = another account, to = attacker, 1 XLM) | refused ([`a56b84ab`](https://stellar.expert/explorer/testnet/tx/a56b84abb2b9d2f45263422b03a1e33df9c96a0e968054d464ba426eb2a42e6e)) | `nobody_can_pay_from_someone_elses_account`, `payment_needs_the_payers_signature` |
| Take a payment that is waiting for someone else | attacker signs inbox.withdraw_pending(recipient = victim, to = attacker) | refused ([`1faa61ae`](https://stellar.expert/explorer/testnet/tx/1faa61ae09de26f0b000fb6e166ecc8e5f220de9f17b6f15e0a8f286a9a14043)) | `only_the_recipient_can_withdraw_their_pending_credit` |
| Claim someone else's waiting payment into your own balance | attacker calls inbox.claim(attacker) hoping to receive the victim's credit | refused | `claim_cannot_redirect_a_pending_credit` |
| Redirect a cross-chain payment to yourself | relay the real message with the recipient swapped for the attacker, reusing Circle's real attestation | refused | `front_run_funds_cannot_be_redirected_with_a_forged_message` |
| Relay a cross-chain message with a made-up attestation | same forged message, attestation bytes replaced | refused | `attestation_with_duplicate_or_too_few_signers_is_refused` |
| Front-run: mint through Circle's forwarder so the payee is never credited | after the forwarder mint above, an honest relay of the real message | recovered: the real payee was credited ([`453973de`](https://stellar.expert/explorer/testnet/tx/453973de7fa1b66699f1ea377bf81984b745173ecb76f077273c4b03ecfe4b61)) | `front_run_mint_through_forwarder_is_still_credited_once` |
| Replay a cross-chain payment to be credited twice | relay the same attested message again | refused | `replaying_a_message_is_refused` |
| Point someone else's private payment at your own invoice | attacker creates an invoice, then submits another account's confidential payment to the pool as payment for it | refused | invoice service signature check (`app/lib/server/pool.ts`) |
| Read another business's invoices | ask the pool service for a business's invoice list, signed with the attacker's key | refused | invoice service signature check (`app/lib/server/pool.ts`) |
| Alter a payment receipt | flip one bit of a genuine receipt's proof | refused | SDK proof verification |
| Reuse a receipt made for someone else | a second verifier checks a receipt that was made for the first | refused | SDK proof verification |
| Claim another invoice's payment as yours | attacker creates an invoice, then settles it with a transaction that paid a different invoice | refused | invoice service event check (`app/lib/server/pool.ts`) |
| Get an invoice paid out twice by racing the service | pay one invoice, then send four settle requests at the same moment | paid out exactly once ([`94838f8c`](https://stellar.expert/explorer/testnet/tx/94838f8c1502d076ce99ce3ddf0e020e37fd7e52cc50f2cedb5f5ac2fc9126c1)) | payout lock and status check (`app/lib/server/pool.ts`) |
| Get a plain XLM payment sponsored | a signed classic payment, not a Hushfold contract call | refused |  |
| Get another contract's call sponsored | a call to the native XLM token contract | refused |  |
| Get an inbox admin call sponsored | inbox.set_fee, a Hushfold contract but not a sponsored function | refused |  |
| Make the sponsor pay a huge fee | an allowed call (merge) asking for a 5 XLM fee | refused |  |
| Make the sponsor the transaction's source | an allowed call whose transaction source is the sponsor account | refused |  |
| Run the operation as the sponsor | the attacker's transaction, with the operation's source set to the sponsor | refused |  |
| Sneak a second operation in | two allowed calls in one transaction | refused |  |
| Get an unsigned transaction sponsored | an allowed call nobody signed | refused |  |
| Send a fee bump for re-wrapping | a fee-bump transaction instead of an inner one | refused |  |
| Use more than the daily sponsored allowance | the same account asks again and again | refused |  |
| Open an account that already exists | ask the service to open (and fund the reserve of) an existing account | refused |  |
| Read one account with another account's view key | present the victim's view key relabelled as another account, as the View page receives it | refused |  |
| Control: the honest archive's history adds up to the balance |  | refused |  |
| Feed a wallet a doctored event archive: change one payment's amount | serve the archive with one of the account's private payments changed | refused |  |
| Feed a wallet a doctored event archive: leave one payment out | serve the archive without one of the account's payments in | refused |  |
| Spend the same pool notes twice: replay a private send | resubmit a confirmed private send's proof and data from another account | refused |  |
| Redirect a pool withdrawal to yourself | take an unsent withdrawal's proof and swap the recipient for the attacker | refused |  |
| Withdraw more than the proof allows | take an unsent withdrawal's proof and multiply its amount by ten | refused |  |
| Alter a Groth16 proof | flip one bit of an unsent withdrawal's proof | refused |  |
| Make the relay the sender of a deposit (paid from its own tokens) | a real deposit's proof and data with the relay as source and sender | refused |  |
| Get the relay to sign for another sender | a pool transfer whose sender is the attacker, relay as source | refused |  |
| Get the relay to sign a token transfer from itself | XLM token transfer from the relay to the attacker, relay as source | refused |  |
| Make the relay pay a huge fee | a pool transfer asking for a 90 XLM fee | refused |  |
<!-- attacks:end -->

Who can see what, and what each part of Hushfold is trusted to do:
[`docs/security.md`](docs/security.md).

The contract's 30 tests (`cargo test`) attack it too: paying from another
account, redirecting a held payment, forged and replayed cross-chain messages,
attestations with too few or repeated signers, a cross-chain message for
another inbox or chain, oversized amounts, fees over the cap, and an admin
change by anyone but the admin.

## What we found building it

- **Every wallet would have broken a week after deploy.** The RPC keeps about
  7 days of events; our first events age out on 29 Dec. With the RPC pretending
  to keep only 3 hours, all four test wallets failed the SDK's on-chain balance
  check. Fixed with the event archive; with it, all four rebuild the exact
  balance and pass (`npm run archive:check`, [docs/archive-check.json](docs/archive-check.json)).
- **A doctored archive couldn't fake a balance, but it could fake history.**
  Each later event re-encrypts the whole balance, so a changed or missing old
  event doesn't move the balance, and the SDK's check still passes. So the
  wallet and View page also check that the decrypted history adds up to the
  balance; a changed amount or a dropped payment is flagged
  (`npm run attack:viewkey`).

- **Our first pool attacks proved the wrong thing.** Changing the recipient or
  amount of a withdrawal that had already landed was refused, but by the
  spent-notes check, not by the proof. The attack run now holds back a fresh,
  unsent withdrawal and tampers with that, and sends it untouched as a control,
  which the pool accepts; so each refusal is the check it claims to be
  (`npm run attack:pool`).

- **The demo auditor registry publishes its auditor secret.** A token bound
  to it can be read by anyone. Hushfold's tokens use our own registry; the
  app's auditor page shows the published key reading 0 of 3 of our transfers
  and the business's own key reading 3 of 3.
- **Circle's forwarder lets anyone mint to the inbox.** Someone could mint a
  payment to the inbox without the payee ever being credited. Fixed: the inbox
  verifies Circle's attester signatures itself and marks each message credited.
  Attacked live and recovered
  ([`453973de`](https://stellar.expert/explorer/testnet/tx/453973de7fa1b66699f1ea377bf81984b745173ecb76f077273c4b03ecfe4b61) on today's contracts),
  test `front_run_mint_through_forwarder_is_still_credited_once`.
- **Anyone could claim another account's private invoice payment.** The pool
  service accepted any confidential transfer as payment for any invoice. Fixed:
  the payer must sign a note naming the transfer and the invoice. Attacked live
  and refused.
- **A relay first simulated at 32,885 testnet XLM**, from extending storage
  for 120 days at testnet rent. Fixed: the inbox extends only its own instance,
  by 7 days when under 1 day.
- **USDC payments failed with contract error #13** until the fee treasury
  had a USDC trustline. The deploy script now says so.

## How it runs

```
Stellar wallet ──pay / pay_invoice──▶ Hushfold inbox (one per asset) ──deposit──▶ confidential token
Other chain ──CCTP burn──▶ Circle forwarder ──▶ inbox.relay ────────────────────▶   (encrypted balances,
                                                       │                               proofs checked on chain)
                                       not registered ─┴─▶ held: claim / withdraw_pending
invoice ──▶ pool account ──▶ invoice service (Vercel functions) ──confidential transfer──▶ business

Stellar wallet ──deposit + Groth16 proof──▶ private pool (XLM, USDC) ──withdraw──▶ any address
private send / withdraw ──proof made in the browser──▶ relay (signs as sender) ──transact──▶ private pool
```

| Part | Where |
|---|---|
| Inbox contract (Rust, Soroban SDK 30.1) | `contracts/hushfold-inbox` |
| Register, balance, bench, proof, attack and verify tools; view-key, archive and browser checks | `operator/` |
| Private pools: browser client, relay, bootnode | `app/lib/pool.ts`, `app/lib/server/relay.ts`, `app/app/api/bootnode/` |
| Event archive (raw token events beyond the RPC's 7 days) | `app/lib/server/archive.ts`, `app/app/api/archive/`, `.github/workflows/archive.yml` |
| Web app (Next.js; proofs made in the browser) | `app/` |
| Invoice service (Next.js API routes; payout proofs made on the server) | `app/lib/server/`, `app/app/api/` |
| Fee sponsor (fee-bump transactions, sponsored accounts) | `app/lib/server/sponsor.ts`, `app/app/api/sponsor/` |
| Deployed addresses | `deployments/testnet.json`, `deployments/pools-testnet.json` |
| Every result file | `bench/results/` |

| Asset | Inbox | Confidential token |
|---|---|---|
| USDC | `CBPGXSX7BTE2DKTA7KKTLOBFP2H53DCUEA5UFUPXSTHPHD4GQBUER4GN` | `CBSFWOZVISS6M6HX5P5VRCGWTUURQGL5K7QV4QKHJYBEXJOUGADMNNZG` |
| EURC | `CAC4CTHXNUHKB7GILH7T4DVKE4C5HVVYD76NZL2QK34ZM5PXHEUUBEDT` | `CBP76PW2NK3HZRMN3WSHNCHER7MSYDJMZI67VGXVLGXJVCYHRLRPTEWC` |
| XLM | `CAXBVB2HX6PYPVB7CRYJW4GR3SQVWP3HWFLCUZ6STLRHWA4BK2NK4N7B` | `CCVJ3RKWS42J6CO3ZZEKV5ZE524BTRB7RRGRS3VFCFHRQQOWQUFX34YB` |

Auditor registry `CDFVDLZGPAHCQRCQE74S47FJT7Q63EZZR2LKD2VME3H557QFBCDM6SHC`,
verifier `CCKP6V2F4JAGQKWI6MR6VMD5Q724ZQR54XIF4PVDRQAYMQQ2F34TB2EF`, pool
account `GBYSX6KYXQO7HWGKJQ55G4RYHGIX5PCB27UAN6JAP7RAZM5NFVQBEAKJ`.

| Private pool | Pool contract |
|---|---|
| XLM | `CBWAYYAPKGPM7RKTVNHWCIEPTSMHPIXD4337N76ZGIYAMGUES73EW2XF` |
| USDC | `CAQI4VCAIQL3OVC4OHRWPEFYR2EI723TEJIBCOQF532EGXM7SUEYT7F7` |

Groth16 verifier `CC32L6JAHGSDQNEYI76WLW2MFTQE5W47RWM6ZWW6M2ZY4UPJKK6XB2XZ`, public
key registry `CCCHBXFX6TX5KO4RVDVIHNHW3N3UHDXUXFDJURKBVQWIDOO4YYIA3SMS`, relay
(Hushfold's fee sponsor) `GDWJ4YZ5JKFWSL3JAUOHRTN3X4YEHOR2VSME3YYMODOTFKAC5YLGPFG7`.

## Road to mainnet

Hushfold runs on testnet on purpose: two of the things it is built on are not
ready to hold real money yet, and we would rather show that than hide it. This
is what has to happen first, and who does it.

| Before real money | Why | Who |
|---|---|---|
| Independent audit of the inbox contract, the relay and the fee sponsor | Our own tests and 36 live attacks are not an audit | Hushfold |
| Stellar Private Payments audited, and its circuit keys made in a large public ceremony | It is a reference implementation, and today's testnet keys come from four contributors: if all four kept their randomness they could forge proofs | Nethermind, then Hushfold redeploys the pools |
| Confidential Tokens on full zero-knowledge proofs | The on-chain verifier accepts UltraHonk proofs without the zero-knowledge option today; OpenZeppelin is moving it to full zero-knowledge | OpenZeppelin, then Hushfold redeploys the tokens |
| Admin keys behind a multisig with a delay | One testnet account holds the inbox and pool admin roles. Neither can move anyone's money, but they can change fees, pause pool deposits and re-point the pool's block list | Hushfold |
| More than one relay, with monitoring | One relay can refuse private sends (it can't take or redirect money); the relay and fee sponsor need balance alerts and per-account limits tuned for real traffic | Hushfold |
| A block-list operator for the pools | The pools already check a block list on every deposit and spend; on mainnet someone accountable has to run it | Hushfold, or a compliance provider |
| Start with low pool limits | The pools' per-deposit limits are set for testnet; with real money they start small and rise as the code earns trust | Hushfold |
| Our own RPC and event indexer | Balances and pool notes are rebuilt from every event; today the archive is a Redis store on Vercel | Hushfold |

Two things get easier on mainnet: storage rent is far lower (a new 224-byte
entry costs 0.044 XLM on mainnet against 15.25 testnet XLM, [measured](#measured)),
and Circle CCTP and real USDC and EURC are already there.

## Run it yourself

Rust 1.97.0 (pinned in `rust-toolchain.toml`) with the `wasm32v1-none` target, the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30, Node 22.

```sh
cargo test                                   # 30 contract tests
stellar contract build --package hushfold-inbox

cd operator && npm install
npm run verify                               # re-check everything against the chain
npm run verify -- --live                     # and make 5 fresh confidential payments
SECRET=S... ASSET=USDC npm run register      # register an account (proof made locally)
SECRET=S... npm run balance                  # decrypt an account's balances
ASSET=XLM AUDITOR_SECRET=... npm run proof   # every flow, fresh accounts
ASSET=XLM N=50 AUDITOR_SECRET=... npm run bench
npm run attack
npm run attack:sponsor                       # try to make the fee sponsor pay for or sign the wrong thing
npm run attack:viewkey                       # forged view keys and a doctored event archive
npm run attack:pool                          # double spends, redirected withdrawals, forged Groth16 proofs, relay abuse
npm run viewkey && npm run archive:check     # view keys can't spend; balances rebuild beyond the RPC's 7 days
npm run browser                              # three browsers on the live site: view key, statements, receipts
npm run pool                                 # the private pools on the live site, and the same wallet on another device
npm run links                                # claim links: made, claimed with no wallet, claimed twice, damaged, taken back
npm run receipts                             # pool receipts: verified, refused when changed or for another request, spent
N=20 npm run pool:bench                      # private sends, each searched on Horizon for sender, recipient, amount
node ../scripts/readme-blocks.mjs            # rewrite this README's tables from bench/results

cd ../app && npm install
POOL_SECRET=S... REGISTRY_MANAGER_SECRET=S... SPONSOR_SECRET=S... npm run dev   # app, invoice API, fee sponsor and pool relay on :3000 (local file store)
```

Test USDC and EURC come from [Circle's faucet](https://faucet.circle.com)
(network "Stellar"). To deploy your own, create a confidential token per
asset bound to your own auditor registry (never one whose auditor secret is
published), then
`ADMIN=… POOL=… CODE=USDC ISSUER=G… CTOKEN=C… ./scripts/deploy-testnet.sh`.
The fee treasury needs a trustline to each issued asset.

## Repository

| Path | What is there |
|---|---|
| `contracts/hushfold-inbox/` | the inbox contract (Rust, Soroban): pay, pay an invoice, hold, claim, the cross-chain relay with its message and attestation checks; `src/test.rs` and `src/test_cctp.rs` its 30 tests |
| `app/app/` | the website: the landing page, `/docs`, and the wallet screens (`/app`, `/hide`, `/receive`, `/pay`, `/prove`, `/auditor`, `/view`, `/pool`, `/claim`, `/verify`, `/device`) |
| `app/app/api/` | the invoice service, fee sponsor, pool relay, bootnode and event archive routes, run as Vercel functions |
| `app/lib/` | the wallet (`wallet.ts`), the private pool client and claim links (`pool.ts`), wallets through Stellar Wallets Kit (`wallets.ts`), view keys (`viewkey.ts`), statements, signers, cross-chain and fee sponsor clients; `server/` the invoice service (`pool.ts`), the fee sponsor (`sponsor.ts`), the pool relay (`relay.ts`), the event archive (`archive.ts`) and the store |
| `operator/src/` | the command-line wallet (`cli.ts`) and the tools behind every number in this README: bench, proof run, attacks (contracts, fee sponsor, view keys, pools), browser and pool checks, pool bench, verify; `operator/bootnode-check/` the short-RPC bootnode test |
| `scripts/` | the testnet deploy, the README block generator, the mainnet market sample and the fee comparison |
| `bench/results/` | their output: measured runs, proof runs, attacks, the market sample |
| `deployments/` | every deployed contract and account on testnet, with the inbox Wasm fingerprint; `pools-testnet.json` the private pools |
| `docs/` | testnet evidence (every live run with its transactions), the command-line transcript, screenshots |
| `vendor/` | the confidential token SDK v0.4.0 by brozorec (MIT), packed unchanged, with its checksum. The Stellar Private Payments SDK (Apache-2.0, circuits LGPL with their notice and source) comes from npm and is copied into the site at build (`app/scripts/prepare.mjs`) |

## License

[MIT](LICENSE). The built website also bundles third-party code under its own licences, including GPL and AGPL wallet connectors: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
