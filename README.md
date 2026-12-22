# Hushfold

Get paid on Stellar without putting your balance on display.

Every Stellar account balance and payment is public. A freelancer paid in
USDC shows every client what they earn; a business shows competitors its
suppliers and payroll. Hushfold lands USDC, EURC or XLM in a
**confidential balance** (an OpenZeppelin Confidential Token) that only the
owner, and the auditor the owner chooses, can read. Anyone can pay a
Hushfold user, from Stellar or, for USDC, from another chain through Circle
CCTP, even before that user has signed up.

Built during Stellar Hacks: Full Orbit (December 2026). Testnet only.

---

## Judges start here

**1. Check our claims against the chain, one command (about 2 minutes):**

```sh
git clone <this repository> && cd hushfold/operator
npm install
npm run verify
```

It checks that the Wasm running at each inbox address is byte-for-byte the
contract in this repository, re-scans every recorded payment for its amount,
and confirms every recorded attack was refused on chain. Add `-- --live` to
also make 5 fresh confidential payments and check them.

**2. Try the app** (connect Freighter, or let it create a test account for
you; test USDC and EURC come from [Circle's faucet](https://faucet.circle.com),
network "Stellar"):

```sh
cd app && npm install && npm run dev          # http://localhost:3000
cd operator && POOL_SECRET=S... npm run pool  # invoices; see "Run it" below
```

**3. Read the evidence:** [`bench/results/`](bench/results) (machine-readable
runs), [`docs/testnet-evidence.md`](docs/testnet-evidence.md) (every run, with
transaction hashes) and [`docs/screenshots/`](docs/screenshots).

---

## Measured

50 real confidential XLM payments on testnet with random amounts
([`bench/results/XLM-2026-12-22T16-16-14-971Z.json`](bench/results/XLM-2026-12-22T16-16-14-971Z.json)).
For each one, `npm run bench` scanned everything the network stores about the
transaction (raw XDR in three integer encodings, plus the RPC's decoded JSON)
for the amount and for the sender's new balance.

| Measure | Result |
|---|---|
| Payments where the amount appears anywhere in the transaction | **0 of 50** |
| Payments where the sender's new balance appears | **0 of 50** |
| Decrypted to the exact amount by the recipient | **50 of 50** |
| Readable with the business's own auditor key | **50 of 50** |
| Readable with a random key | **0 of 50** |
| Median proof time (Node, 2 cores) | 2.57 s |
| Median submit time | 2.21 s |
| Median network fee | 0.0102 XLM |

The scanner is checked both ways: on a public inbox payment it finds the
amount in all three encodings; on the confidential ones it finds nothing.

In the browser (headless Chrome, 2 cores) a registration proof took 4.9 s
end to end, a private send 8.5 s and a withdrawal 4.9 s, including
submission.

## Attacked

`npm run attack` runs these for real against the testnet contracts and the
pool service ([`bench/results/attacks-*.json`](bench/results)).

| Attack | Result |
|---|---|
| Pay out of someone else's account (`pay` signed by the attacker) | refused on chain, tx `5519fa1c…` |
| Take a payment waiting for someone else (`withdraw_pending`) | refused on chain, tx `1f028b62…`; victim's credit unchanged |
| Claim someone else's waiting payment into your own balance | refused, `NothingPending` |
| Redirect a cross-chain payment: real message, recipient swapped, Circle's real attestation | refused, `BadAttestation` |
| Relay a cross-chain message with a made-up attestation | refused, `BadAttestation` |
| Front-run: mint through Circle's permissionless forwarder so the payee is never credited | recovered: the inbox verified Circle's attesters itself and credited the right payee, tx `f855bf4d…` |
| Replay a cross-chain payment | refused, `AlreadyCredited` |
| Point someone else's private payment to the pool at your own invoice | refused by the pool service: the sender must sign |
| Read another business's invoices | refused, 401 |
| Alter a payment receipt (one bit of the proof) | refused at proof verification |
| Reuse a receipt made for someone else | refused at proof verification |

**11 of 11 refused.** Two of these were real holes found while building
(the forwarder front-run and the private-payment hijack) and fixed before
these runs. The contract also has 30 unit tests, most of them attack cases:
`cargo test`.

## What it does

**Two ways in, one inbox per asset** (`contracts/hushfold-inbox`):

- **From Stellar.** `pay(from, to, amount)` takes USDC, EURC or XLM and
  deposits it into the recipient's confidential balance in the same
  transaction. `pay_invoice(from, invoice, amount)` pays an opaque invoice id
  instead (see below). Fee 0.25%, capped at 1% by the contract.
- **From another chain (USDC).** The sender burns USDC with Circle CCTP V2 and
  a hook that forwards the mint to the inbox, naming an account or an invoice.
  `relay(message, attestation)` mints and deposits in one Stellar transaction.
  Tested from Arc testnet; the contract accepts any CCTP source domain.

**Paying someone who has not signed up.** The confidential token cannot
credit an unregistered account, so the inbox holds the payment. Once the
recipient registers, anyone can `claim` it into their confidential balance,
or the recipient can `withdraw_pending` it as plain USDC.

**Invoices that name no one.** An invoice payment goes to the operator's pool
account; the pool service (`operator/src/pool-service.ts`) pays the business
with a confidential transfer. Paid from a hidden balance, the chain shows only
"this account paid the pool".

**Private sends, withdrawals, receipts, auditors.** In the app: send to
another member with the amount hidden; withdraw to a public balance; prove one
payment's amount to one person with a receipt (selective disclosure, checked
with no account); each business registers its own auditor key and picks it
at sign-up.

### What is public and what is hidden

| Step | Public | Hidden |
|---|---|---|
| Pay an account from a public balance | payer, recipient, amount of this payment | the recipient's balance and everything after |
| Pay an invoice from a public balance | payer, amount paid in, invoice id | which business, how much the pool paid it |
| Pay an invoice from a hidden balance | that the payer paid the pool | amount, invoice, business |
| Send privately | sender and recipient | amount, both balances |
| Withdraw | account and amount | the balance left |

## Architecture

```
Stellar wallet ──pay / pay_invoice──▶ Hushfold inbox (one per asset) ──deposit──▶ OpenZeppelin confidential token
Other chain ──CCTP burn──▶ Circle forwarder ──▶ inbox.relay ────────────────────▶   (balances = commitments,
                                                       │                               proofs verified on chain)
                                       not registered ─┴─▶ held: claim / withdraw_pending
invoice ──▶ pool account ──▶ pool service ──confidential transfer──▶ business
auditor registry (ours): one key per business; every transfer carries an encrypted copy for each party's auditor
```

| Part | Where |
|---|---|
| Inbox contract (Rust, Soroban SDK 30.1) | `contracts/hushfold-inbox` |
| Pool service, deploy and run scripts, bench, attack, verify | `operator/` |
| Web app (Next.js; proofs in the browser with bb.js) | `app/` |
| Deployment addresses | `deployments/testnet.json` |

### Testnet contracts

| Asset | Inbox | Confidential token |
|---|---|---|
| USDC | `CBPGXSX7BTE2DKTA7KKTLOBFP2H53DCUEA5UFUPXSTHPHD4GQBUER4GN` | `CBSFWOZVISS6M6HX5P5VRCGWTUURQGL5K7QV4QKHJYBEXJOUGADMNNZG` |
| EURC | `CAC4CTHXNUHKB7GILH7T4DVKE4C5HVVYD76NZL2QK34ZM5PXHEUUBEDT` | `CBP76PW2NK3HZRMN3WSHNCHER7MSYDJMZI67VGXVLGXJVCYHRLRPTEWC` |
| XLM | `CAXBVB2HX6PYPVB7CRYJW4GR3SQVWP3HWFLCUZ6STLRHWA4BK2NK4N7B` | `CCVJ3RKWS42J6CO3ZZEKV5ZE524BTRB7RRGRS3VFCFHRQQOWQUFX34YB` |

Auditor registry `CDFVDLZGPAHCQRCQE74S47FJT7Q63EZZR2LKD2VME3H557QFBCDM6SHC`,
verifier `CCKP6V2F4JAGQKWI6MR6VMD5Q724ZQR54XIF4PVDRQAYMQQ2F34TB2EF`, pool
account `GBYSX6KYXQO7HWGKJQ55G4RYHGIX5PCB27UAN6JAP7RAZM5NFVQBEAKJ`.

## Run it

Prerequisites: Rust 1.97 with the `wasm32v1-none` target, the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30, Node 22.

```sh
cargo test                                   # 30 contract tests
stellar contract build --package hushfold-inbox

cd operator && npm install
SECRET=S... ASSET=USDC npm run register      # register an account (proof made locally)
SECRET=S... npm run balance                  # decrypt an account's balances
POOL_SECRET=S... REGISTRY_MANAGER_SECRET=S... npm run pool
AUDITOR_SECRET=... ASSET=XLM N=50 npm run bench
npm run attack
npm run verify

cd app && npm install && npm run dev
```

To deploy your own: create a confidential token per asset with the
OpenZeppelin confidential token factory, bound to your own auditor registry
(never a registry whose auditor secret is published), then
`ADMIN=… POOL=… CODE=USDC ISSUER=G… CTOKEN=C… ./scripts/deploy-testnet.sh`.
The fee treasury needs a trustline to each issued asset.

## Fees: testnet versus mainnet

Testnet rent is currently far above mainnet's. `scripts/fee-compare.mjs`
simulates the same new 224-byte storage entry on both: **15.25 XLM on
testnet, 0.044 XLM on mainnet** (2026-12-22), with identical write and compute
fees. So the first payment to a new account costs tens of testnet XLM
(Friendbot gives 10,000); later payments cost about 0.01 XLM. We have not run
the inbox on mainnet; per-action mainnet costs of roughly 0.01 to 0.03 XLM
are estimates from these measured parameters.

## Limits, stated plainly

- **Not audited.** Neither the inbox, the OpenZeppelin confidential token
  library (v0.9.0-rc.1) nor the SDK. Testnet only.
- **Proofs are not zero-knowledge yet.** The on-chain UltraHonk verifier
  supports only the non-ZK flavour today, so proofs carry no witness-hiding
  guarantee. Amounts and balances are still encrypted and committed. A fully
  zero-knowledge rail, Nethermind's Stellar Private Payments (Groth16), is the
  planned next step: we deployed our own USDC pool with an auditor view key on
  testnet, but its deposits currently exceed testnet's per-transaction fee
  limit (about 1,049 XLM of rent).
- **The first step in is public.** Money entering from a public balance shows
  its amount; privacy starts after it. Paying from a hidden balance hides it.
- **The pool operator** knows which business each invoice belongs to and holds
  invoice funds until its next payout round.
- **History window.** Balances are rebuilt from events; the public RPC keeps
  about a week of them. Open the app at least weekly, or run an indexer.
- **Cross-chain** is tested from Arc testnet only.

## Built on, and what is ours

- [OpenZeppelin Confidential Tokens](https://github.com/OpenZeppelin/stellar-contracts) (stellar-confidential v0.9.0-rc.1): the confidential token, verifier and auditor registry contracts. Not ours.
- [stellar-confidential-token-sdk](https://github.com/brozorec/stellar-confidential-token-sdk) v0.4.0 (MIT), vendored unchanged in `vendor/`. Not ours.
- Circle CCTP V2 on Stellar. Not ours.
- The browser proving setup (serving bb.js as native ESM, cross-origin isolation) follows the MIT-licensed OpenZeppelin confidential token demo; the files that do say so.
- Ours, written during the hackathon: the inbox contract and its tests, the pool service, the bench, attack and verify tools, the deploy scripts and the web app.
