# Hushfold

[![test](https://github.com/Shanks-btc/Hushfold/actions/workflows/test.yml/badge.svg)](https://github.com/Shanks-btc/Hushfold/actions/workflows/test.yml)

**A confidential token wallet for Stellar.**

Every Stellar balance is public: anyone who knows your address can read what
you hold and every payment you receive. Hushfold is a wallet that keeps USDC,
EURC and XLM in **confidential balances** (OpenZeppelin Confidential Tokens)
that only you, and the auditor you choose, can read. You send and withdraw
with proofs made in your browser, and prove one payment to one person without
showing the rest. Anyone can pay into it, from Stellar or, for USDC, from
another chain through Circle CCTP, even before you have signed up.

**Live:** [hushfold.vercel.app](https://hushfold.vercel.app) · **Repository:** [Shanks-btc/Hushfold](https://github.com/Shanks-btc/Hushfold)

**What that looks like:** we made 50 confidential payments on Stellar testnet
with random amounts and searched everything the network stores about each one.
The amount was in **0 of 50**. The recipient decrypted the exact amount in
**50 of 50**, the business's auditor key read **50 of 50**, and a random key
read **0 of 50**. Every Hushfold flow, from a first payment to a receipt for
one payment, has run on the deployed contracts:
[10 of 10 steps, each with its transaction](#proof-every-flow-on-the-deployed-contracts).

Built during Stellar Hacks: Full Orbit (December 2026). Testnet only, not audited.

![Hushfold landing page: a real testnet invoice, paid from a hidden balance](docs/screenshots/landing.png)

## Judges: start here

| Path | Time | You need |
|---|---|---|
| [**hushfold.vercel.app**](https://hushfold.vercel.app): open the app, press "Use a test account", pick XLM, register, pay, send privately, withdraw | 3 minutes | Nothing. The site makes a funded testnet account in your browser |
| [Proof table](#proof-every-flow-on-the-deployed-contracts): open any step's transaction on the explorer | 1 minute | Nothing |
| [A private payment on the explorer](https://stellar.expert/explorer/testnet/tx/c27adefd6352bb13686adcdffcec3e371ccf4a79fe5d35cbb25d3ddad7fd0db0): 1.2345678 XLM sent; the page shows who, when and the fee, and the amount is not there | 1 minute | Nothing |
| [We attacked it](#we-attacked-it-first): 11 real attacks, with the refused transactions | 2 minutes | Nothing |
| `git clone https://github.com/Shanks-btc/Hushfold && cd Hushfold/operator && npm install && npm run verify` | 3 minutes | Node 22. Checks that the code running at each inbox address is this repository's, re-reads every payment, proof step and attack on chain |
| `cd app && npm install && npm run dev` | 5 minutes | Node 22. The app on localhost:3000; it can make you a funded test account, no wallet needed |

### For the judges

| Judged on | Where to see it |
|---|---|
| **Working product** (30) | [Proof](#proof-every-flow-on-the-deployed-contracts): 10 flows on the deployed inboxes, each with its transaction, re-checked by `npm run verify`. The live site runs register, pay, private send and withdraw with proofs made in the browser ([live run](docs/testnet-evidence.md#live-site-hushfoldvercelapp-2026-12-22)) |
| **Innovation** (25) | Circle's cross-chain USDC minted straight into a confidential balance in one Stellar transaction; payments to people who have not signed up; invoice payments that do not name the business; a receipt that proves one payment and nothing else. [What it uses from Stellar](#what-it-uses-from-stellar) |
| **Market fit** (25) | [Who it is for](#who-it-is-for). Each business picks its own auditor key, so its accountant can read its books and no one else can |
| **Code quality** (20) | [CI on every push](https://github.com/Shanks-btc/Hushfold/actions/workflows/test.yml); 30 contract tests, 20 of which check that something is refused; 0 clippy warnings; [11 live attacks](#we-attacked-it-first); [what we found and fixed](#what-we-found-building-it); one command re-checks every claim on this page |

## Proof: every flow on the deployed contracts

`npm run proof` creates fresh testnet accounts and runs every flow against
the deployed inbox. The table below is written from its result file by
`scripts/readme-blocks.mjs`.

<!-- proof:start (written by scripts/readme-blocks.mjs; do not edit by hand) -->
Run on 2026-12-22 against the deployed XLM inbox [`CAXBVB2H…`](https://stellar.expert/explorer/testnet/contract/CAXBVB2HX6PYPVB7CRYJW4GR3SQVWP3HWFLCUZ6STLRHWA4BK2NK4N7B), with fresh accounts ([`proof-XLM-2026-12-22T18-21-38-810Z.json`](bench/results/proof-XLM-2026-12-22T18-21-38-810Z.json)). **10 of 10 steps passed.**

| Step | What ran | Result | Transaction |
|---|---|---|---|
| Pay a registered business | inbox.pay 1 XLM | landed in the business's confidential balance | [`a3fce13a`](https://stellar.expert/explorer/testnet/tx/a3fce13adbe55555ce7a101ec69c29808489480f1951c2b3da1ddfa1ba03d0b6) |
| Pay someone not signed up yet | inbox.pay 0.5 XLM to an unregistered account | held by the inbox for them | [`27334566`](https://stellar.expert/explorer/testnet/tx/27334566ae409404f0938d98a5dcbada0425db3e0e1d994dca589a36dbd0b6c4) |
| They sign up, the held payment moves in | register (proof made locally), then claim called by someone else | registered ([`5089ebfd`](https://stellar.expert/explorer/testnet/tx/5089ebfd98a0d4208ea1abae543ab639402e65e24482156316fe95bc75f7af36)); their decrypted balance is 0.49875 XLM | [`7e705b70`](https://stellar.expert/explorer/testnet/tx/7e705b70ec588c980e17226cd8860751f3161eeb781ccad6516e41ab01710c7c) |
| Pay an invoice from a public balance | pay_invoice 2 XLM; the pool service pays the business | business address in the payment: no; paid out by confidential transfer 15 s after the payment ([`c99a36ee`](https://stellar.expert/explorer/testnet/tx/c99a36ee5b5e65f647add4a087eb9cb3a1ffe69e8b9d642d3f7865aab6f0ac43)) | [`c126e092`](https://stellar.expert/explorer/testnet/tx/c126e09215017993308c019dbde4867b154e06d43ea811ad3481f9941d122ad2) |
| Send privately | confidential transfer of 1.2345678 XLM, proof made locally | amount found in the transaction: no; sender's new balance found: no | [`d6318562`](https://stellar.expert/explorer/testnet/tx/d6318562822e48cf8a8d5323fc8f6ac81c687a56ba5fb2eec51a252c33b76c42) |
| Pay an invoice from a hidden balance | confidential transfer of 0.75 XLM to the pool, plus a signed note to the pool service | amount, invoice or business in the payment: none; business paid by confidential transfer 15 s after the payment ([`1df54f45`](https://stellar.expert/explorer/testnet/tx/1df54f45607f16cc6f5b41a53f51127fdd29ffa2d0bc338bec215aabe3f54c02)) | [`3e666325`](https://stellar.expert/explorer/testnet/tx/3e6663258e618d01c8c0042ad8e4a1ce7c9c296c242e729f30f93360507947ef) |
| Withdraw to a public balance | confidential withdraw of 0.5 XLM | the amount withdrawn is public, as it must be; the balance left found in the transaction: no | [`efbddd01`](https://stellar.expert/explorer/testnet/tx/efbddd018a5014f30d6fff4d18302d95eff623bcb7ba91f22c5ab8e624d66b40) |
| Prove one payment with a receipt | the business proves the private send's amount to one verifier | verifier with no account confirmed 1.2345678 XLM for this one payment | [`d6318562`](https://stellar.expert/explorer/testnet/tx/d6318562822e48cf8a8d5323fc8f6ac81c687a56ba5fb2eec51a252c33b76c42) |
| The business's auditor reads it | auditor key for auditor id 1, then a random key | auditor key: 1.2345678 XLM; random key: cannot read | [`d6318562`](https://stellar.expert/explorer/testnet/tx/d6318562822e48cf8a8d5323fc8f6ac81c687a56ba5fb2eec51a252c33b76c42) |
| Take a held payment out as plain tokens | pay 0.4 to an account that never registers, which then calls withdraw_pending | the transaction pays out 0.399 XLM as a plain payment (held by [`5c04b221`](https://stellar.expert/explorer/testnet/tx/5c04b22117f728b58390be0a38e5403a772acb54f1ddfb85bdc98af4f3b3a749)) | [`90f7c5e7`](https://stellar.expert/explorer/testnet/tx/90f7c5e725823e301d0e45822a20e4a21dff978775d9499113c507251b25792a) |
<!-- proof:end -->

## Who it is for

A freelancer or small business paid in USDC or EURC on Stellar. Today every
client, competitor and stranger can open their address on an explorer and
read what they earn, who pays them and what they hold. They need to be paid
by anyone, without the payer installing anything, and to show their
accountant or a tax office exactly what they must, and no more.

## What it does

**Two ways in, one inbox per asset** (`contracts/hushfold-inbox`):

- **From Stellar.** `pay(from, to, amount)` takes USDC, EURC or XLM and
  deposits it into the recipient's confidential balance in the same
  transaction. Fee 0.25%, capped at 1% by the contract.
- **From another chain (USDC).** The sender burns USDC with Circle CCTP V2,
  with a hook naming an account or an invoice. `relay(message, attestation)`
  mints and deposits in one Stellar transaction. Tested from Arc testnet.

**Paying someone who has not signed up.** The inbox holds the payment. Once
they register, anyone can `claim` it into their confidential balance, or they
can `withdraw_pending` it as plain tokens.

**Invoices that name no one.** `pay_invoice(from, invoice, amount)` pays an
opaque invoice id to a shared pool account; the invoice service pays the
business by confidential transfer. The payer's transaction never names the
business (the payout does name it as recipient, with the amount hidden). Paid
from a hidden balance, the chain shows only "this account paid the pool".

**The invoice service runs as Vercel functions** (`app/lib/server/pool.ts`,
`app/app/api/`). It does not poll: right after paying, the payer's app tells it
which transaction paid; it checks that transaction on chain and pays the
business at once (15 s from payment to payout in the proof run). The business's
invoice page asks again when it opens, and a daily job sweeps anything left.
Invoices and the pool's own confidential balance state live in a Redis store
(Upstash); a lock lets only one payout per asset run at a time.

**Private sends, withdrawals, receipts, auditors.** Send to another member
with the amount hidden; withdraw to a public balance; prove one payment's
amount to one person with a receipt they check without an account; each
business registers its own auditor key.

| Step | Public | Hidden |
|---|---|---|
| Pay an account from a public balance | payer, recipient, amount of this payment | the recipient's balance and everything after |
| Pay an invoice from a public balance | payer, amount paid in, invoice id | which business, how much the pool paid it |
| Pay an invoice from a hidden balance | that the payer paid the pool | amount, invoice, business |
| Send privately | sender and recipient | amount, both balances |
| Withdraw | account and amount | the balance left |

## What it uses from Stellar

| Stellar part | What Hushfold does with it | Where |
|---|---|---|
| Soroban contracts | One inbox contract per asset: pay, hold, claim, invoices, cross-chain relay | `contracts/hushfold-inbox/src/lib.rs` |
| Stellar Asset Contracts | USDC, EURC and native XLM moved by the inbox through the token interface | `lib.rs` |
| Contract authorisation (`require_auth`, `authorize_as_current_contract`) | The payer signs once; the inbox then deposits into the confidential token itself, in the same transaction | `lib.rs` |
| OpenZeppelin Confidential Tokens | Balances kept as encrypted commitments, proofs checked by the on-chain verifier, an encrypted copy of each transfer for each side's auditor | our tokens and auditor registry, `deployments/testnet.json` |
| Circle CCTP V2 on Stellar | `CctpForwarder.mint_and_forward` mints to the inbox; `MessageTransmitter.is_nonce_used` tells the inbox whether someone minted first | `lib.rs`, `src/message.rs` |
| Soroban crypto (`keccak256`, `secp256k1_recover`) | The inbox checks Circle's attester signatures itself, so a mint made by someone else still reaches the right payee | `src/attest.rs` |
| Contract events | Wallets rebuild confidential balances, and the pool service finds invoice payments, from events | `app/lib/wallet.ts`, `app/lib/server/pool.ts` |
| SEP-53 message signing | Confidential keys derived from the wallet's signature; signed notes to the pool service | `app/lib/signers.ts`, `app/lib/server/pool.ts` |
| Freighter and Friendbot | Connect a wallet, or get a funded test account in one click | `app/lib/signers.ts` |

## Measured

<!-- measured:start (written by scripts/readme-blocks.mjs; do not edit by hand) -->
50 confidential XLM payments on Stellar testnet with random amounts, 2026-12-22 ([`XLM-2026-12-22T16-16-14-971Z.json`](bench/results/XLM-2026-12-22T16-16-14-971Z.json)). For each one, everything the network stores about the transaction (raw XDR read as i128 and as 64-bit integers both ways, plus the RPC's decoded JSON as text) was searched for the amount and for the sender's new balance.

| Measure | Result |
|---|---|
| Payments where the amount appears anywhere in the transaction | **0 of 50** |
| Payments where the sender's new balance appears | **0 of 50** |
| Decrypted to the exact amount by the recipient | **50 of 50** |
| Readable with the business's own auditor key | **50 of 50** |
| Readable with a random key | **0 of 50** |
| Proof time, middle value (Node, 2 CPU cores) | 2.57 s |
| Submit time, middle value | 2.21 s |
| Network fee, middle value | 0.0102 XLM |
<!-- measured:end -->

The leak scanner is checked both ways: on a public payment it finds the
amount; on the confidential ones it finds nothing. In a headless browser
(2 CPU cores), registering took 4.9 s, a private send 8.5 s and a withdrawal
4.9 s, each including submission ([evidence](docs/testnet-evidence.md)).

Testnet rent is far above mainnet's today: `scripts/fee-compare.mjs`
simulates the same new 224-byte entry on both, **15.25 XLM on testnet and
0.044 XLM on mainnet** (2026-12-22). So the first payment to a new account
costs tens of testnet XLM; later payments cost about 0.01 XLM. We have not run
on mainnet.

## We attacked it first

<!-- attacks:start (written by scripts/readme-blocks.mjs; do not edit by hand) -->
**13 of 13 refused.** Each was run for real against the testnet contracts and the pool service by `npm run attack`.

| Attack | How | Result on testnet | Also attacked by |
|---|---|---|---|
| Pay out of someone else's account | attacker signs inbox.pay(from = another account, to = attacker, 1 XLM) | refused ([`5519fa1c`](https://stellar.expert/explorer/testnet/tx/5519fa1cbacc9e1c84bbb9f8fb40076d6cd9a25b985bf8c5fec6974ff149104e)) | `nobody_can_pay_from_someone_elses_account`, `payment_needs_the_payers_signature` |
| Take a payment that is waiting for someone else | attacker signs inbox.withdraw_pending(recipient = victim, to = attacker) | refused ([`1f028b62`](https://stellar.expert/explorer/testnet/tx/1f028b62f54bbec0e4da6c25d273e61678911d7a799b821e69d93fdf6d744842)) | `only_the_recipient_can_withdraw_their_pending_credit` |
| Claim someone else's waiting payment into your own balance | attacker calls inbox.claim(attacker) hoping to receive the victim's credit | refused | `claim_cannot_redirect_a_pending_credit` |
| Redirect a cross-chain payment to yourself | relay the real message with the recipient swapped for the attacker, reusing Circle's real attestation | refused | `front_run_funds_cannot_be_redirected_with_a_forged_message` |
| Relay a cross-chain message with a made-up attestation | same forged message, attestation bytes replaced | refused | `attestation_with_duplicate_or_too_few_signers_is_refused` |
| Front-run: mint through Circle's forwarder so the payee is never credited | after the forwarder mint above, an honest relay of the real message | recovered: the real payee was credited ([`f855bf4d`](https://stellar.expert/explorer/testnet/tx/f855bf4dd19b2d86d7845b42ad17112004c60c6628baeec71727a418630b6eaa)) | `front_run_mint_through_forwarder_is_still_credited_once` |
| Replay a cross-chain payment to be credited twice | relay the same attested message again | refused | `replaying_a_message_is_refused` |
| Point someone else's private payment at your own invoice | attacker creates an invoice, then submits another account's confidential payment to the pool as payment for it | refused | invoice service signature check (`app/lib/server/pool.ts`) |
| Read another business's invoices | ask the pool service for a business's invoice list, signed with the attacker's key | refused | invoice service signature check (`app/lib/server/pool.ts`) |
| Alter a payment receipt | flip one bit of a genuine receipt's proof | refused | SDK proof verification |
| Reuse a receipt made for someone else | a second verifier checks a receipt that was made for the first | refused | SDK proof verification |
| Claim another invoice's payment as yours | attacker creates an invoice, then settles it with a transaction that paid a different invoice | refused | invoice service event check (`app/lib/server/pool.ts`) |
| Get an invoice paid out twice by racing the service | pay one invoice, then send four settle requests at the same moment | paid out exactly once ([`8e201611`](https://stellar.expert/explorer/testnet/tx/8e201611bd071b0a667ad91e23622e7cf6cf7a94d0430eda23f3379f0a35dc84)) | payout lock and status check (`app/lib/server/pool.ts`) |
<!-- attacks:end -->

The contract's 30 tests (`cargo test`) attack it too: paying from another
account, redirecting a held payment, forged and replayed cross-chain messages,
attestations with too few or repeated signers, a cross-chain message for
another inbox or chain, oversized amounts, fees over the cap, and an admin
change by anyone but the admin.

## What we found building it

- **The demo auditor registry publishes its auditor secret.** A token bound
  to it can be read by anyone. Hushfold's tokens use our own registry; the
  app's auditor page shows the published key reading 0 of 3 of our transfers
  and the business's own key reading 3 of 3.
- **Circle's forwarder lets anyone mint to the inbox.** Someone could mint a
  payment to the inbox without the payee ever being credited. Fixed: the inbox
  verifies Circle's attester signatures itself and marks each message credited.
  Attacked live and recovered
  ([`f855bf4d`](https://stellar.expert/explorer/testnet/tx/f855bf4dd19b2d86d7845b42ad17112004c60c6628baeec71727a418630b6eaa)),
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
- **Wallets rebuild balances from events, and the public RPC keeps about a
  week of them.** An account untouched for longer needs an indexer.

## Limits

- **Not audited.** Neither the inbox, the OpenZeppelin confidential token
  library (v0.9.0-rc.1) nor the SDK. Testnet only.
- **Proofs are not zero-knowledge yet.** The on-chain verifier supports only
  the non-ZK proof flavour today, so proofs carry no witness-hiding guarantee.
  Amounts and balances are still encrypted. A fully zero-knowledge rail is the
  planned next step and is not part of this submission.
- **The first step in is public.** Money entering from a public balance shows
  its amount; privacy starts after it. Paying from a hidden balance hides it.
- **The default auditor (id 1) is the operator's key.** An account that keeps it
  can be read by the operator; register your own auditor key to be the only
  other reader.
- **The pool operator** knows which business each invoice belongs to and holds
  invoice funds until its next payout: 18 s and 27 s in the proof run.
- **The full proof run is in XLM.** USDC ran end to end in the browser on
  the earlier deployment of the same code and with a smoke payment on this
  one; EURC is deployed but has not run end to end, because the faucet would
  not send test EURC yet.
- **Cross-chain** is tested from Arc testnet only.
- **Invoices are not on the live site yet.** The pool service that pays invoices runs as a separate program; on the live site, invoice pages cannot reach it.

## How it runs

```
Stellar wallet ──pay / pay_invoice──▶ Hushfold inbox (one per asset) ──deposit──▶ confidential token
Other chain ──CCTP burn──▶ Circle forwarder ──▶ inbox.relay ────────────────────▶   (encrypted balances,
                                                       │                               proofs checked on chain)
                                       not registered ─┴─▶ held: claim / withdraw_pending
invoice ──▶ pool account ──▶ invoice service (Vercel functions) ──confidential transfer──▶ business
```

| Part | Where |
|---|---|
| Inbox contract (Rust, Soroban SDK 30.1) | `contracts/hushfold-inbox` |
| Register, balance, bench, proof, attack and verify tools | `operator/` |
| Web app (Next.js; proofs made in the browser) | `app/` |
| Invoice service (Next.js API routes; payout proofs made on the server) | `app/lib/server/`, `app/app/api/` |
| Deployed addresses | `deployments/testnet.json` |
| Every result file | `bench/results/` |

| Asset | Inbox | Confidential token |
|---|---|---|
| USDC | `CBPGXSX7BTE2DKTA7KKTLOBFP2H53DCUEA5UFUPXSTHPHD4GQBUER4GN` | `CBSFWOZVISS6M6HX5P5VRCGWTUURQGL5K7QV4QKHJYBEXJOUGADMNNZG` |
| EURC | `CAC4CTHXNUHKB7GILH7T4DVKE4C5HVVYD76NZL2QK34ZM5PXHEUUBEDT` | `CBP76PW2NK3HZRMN3WSHNCHER7MSYDJMZI67VGXVLGXJVCYHRLRPTEWC` |
| XLM | `CAXBVB2HX6PYPVB7CRYJW4GR3SQVWP3HWFLCUZ6STLRHWA4BK2NK4N7B` | `CCVJ3RKWS42J6CO3ZZEKV5ZE524BTRB7RRGRS3VFCFHRQQOWQUFX34YB` |

Auditor registry `CDFVDLZGPAHCQRCQE74S47FJT7Q63EZZR2LKD2VME3H557QFBCDM6SHC`,
verifier `CCKP6V2F4JAGQKWI6MR6VMD5Q724ZQR54XIF4PVDRQAYMQQ2F34TB2EF`, pool
account `GBYSX6KYXQO7HWGKJQ55G4RYHGIX5PCB27UAN6JAP7RAZM5NFVQBEAKJ`.

## Run it yourself

Rust 1.97 with the `wasm32v1-none` target, the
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
node ../scripts/readme-blocks.mjs            # rewrite this README's tables from bench/results

cd ../app && npm install
POOL_SECRET=S... REGISTRY_MANAGER_SECRET=S... npm run dev   # app and invoice API on :3000 (local file store)
```

Test USDC and EURC come from [Circle's faucet](https://faucet.circle.com)
(network "Stellar"). To deploy your own, create a confidential token per
asset bound to your own auditor registry (never one whose auditor secret is
published), then
`ADMIN=… POOL=… CODE=USDC ISSUER=G… CTOKEN=C… ./scripts/deploy-testnet.sh`.
The fee treasury needs a trustline to each issued asset.

## What was built during the hackathon

All of Hushfold was written during Stellar Hacks: Full Orbit: the inbox
contract and its tests, the cross-chain message and attestation checks, the
invoice service, the register, balance, bench, proof, attack and verify tools,
the deploy scripts and the web app.

Taken from others, unchanged: OpenZeppelin's confidential token, verifier and
auditor registry contracts (stellar-confidential v0.9.0-rc.1); the
[stellar-confidential-token-sdk](https://github.com/brozorec/stellar-confidential-token-sdk)
v0.4.0 (MIT), vendored in `vendor/`; Circle CCTP V2 on Stellar. The browser
proving setup (serving bb.js as native ESM, cross-origin isolation) follows
the MIT-licensed OpenZeppelin confidential token demo; the files that do say so.

## License

[MIT](LICENSE)
