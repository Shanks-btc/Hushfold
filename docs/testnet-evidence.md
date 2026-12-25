# Testnet evidence

Everything below ran on Stellar testnet on 2026-12-22 and can be checked on a
block explorer (stellar.expert, testnet).

## Contracts

| What | Address |
|---|---|
| Hushfold (current) | `CDKHMQMMPZPDYHP7BIK25EXKLVMHPI5PGEYMIFIWQYSQTEBPM2YVSNL4` |
| Hushfold (earlier Stellar-only build, same pending/claim/withdraw code) | `CCPXPSHHNQVXPGQND5X7626L2KVGTTWCS7KXN5WQKRZELYSQ5VNZJDP2` |
| Circle CctpForwarder | `CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ` |
| Circle MessageTransmitter | `CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY` |
| Confidential USDC (OpenZeppelin confidential token, deployed through the OpenZeppelin demo factory) | `CAHJYP5KFRKMHJ7Y4GKK4XLG26OK4MIJZ7FRAYTUSGY6N45DF7ZXCXO5` |
| Testnet USDC (Circle, issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |

Inbox settings: fee 25 bps (0.25%), pool account
`GDGCJH7EESJNOHG624ODOLFFRO37DVYXQTDLTTNRYGLDQKMJY6PDC4ZH` (registered with the
confidential token).

## Runs from Stellar (earlier Stellar-only build)

| Flow | Result |
|---|---|
| `pay` 0.3 USDC to a registered account (`GD4CW3JP…SXDN`) | `DepositedPrivately` 2,992,500 + 7,500 fee. Recipient has no USDC trustline. |
| `pay` 0.3 USDC to an account that never registered (`GC6CLBDG…BVTX`) | `HeldPending` 2,992,500; `pending` returns 2,992,500 |
| That account registers (register proof 8.1 s, tx `27781ca6646dca84eb63b8a21a16b4964a8202f14a1cd266faa41af4085b9814`), then a third party calls `claim` | `Claimed` 2,992,500; its decrypted confidential balance is 2,992,500 |
| `pay_invoice` 0.3 USDC, invoice id `7a…7a` (no business address on chain) | `InvoicePaid` 2,992,500 into the pool account's confidential balance |
| `pay` 0.2 USDC to an unregistered account (`GAJ4LJGG…WALP`), which then calls `withdraw_pending` | `PendingWithdrawn` 1,995,000, received as plain USDC |

After the claim the inbox held no USDC and `held_total` was 0.
The registered recipient's decrypted receiving balance rose by exactly
2,992,500 (33,935,000 → 36,927,500).

## Runs on the current build

| Flow | Result |
|---|---|
| `pay` 0.2 USDC from Stellar to `GD4CW3JP…SXDN` | `DepositedPrivately` 1,995,000 + 5,000 fee |
| `pay_invoice` 0.2 USDC, invoice `5c…5c` | `InvoicePaid` 1,995,000 |
| CCTP from Arc testnet (domain 26), burn `0x0a8793aa7d0247a48542e76cc2f2937ee94ee672748a19340fd1ca2145f44410`, then `relay` | `Relayed` (minted 2,000,000) and `DepositedPrivately` 1,995,000 in the same transaction |
| Front-run: burn `0x4b38b81a107b1988bfe27c850ada4b745724b582d83f6d296fe2f0ecb39f8f6e` minted to the inbox by calling Circle's forwarder directly, then `relay` | Inbox verified Circle's two attester signatures on chain and credited 1,995,000 to the right account |
| Replay of that message | refused, `Error(Contract, #12)` AlreadyCredited |

After these runs the inbox held 0 USDC. Arc is only the source chain used
for testing; the contract accepts CCTP messages from any source domain.

Not shown here: refusing a withdrawal of someone else's pending credit is
covered by the unit test `only_the_recipient_can_withdraw_their_pending_credit`.

## Fees

`scripts/fee-compare.mjs` simulates the same new 224-byte storage entry on
testnet and mainnet: 15.25 XLM on testnet, 0.044 XLM on mainnet
(2026-12-22). Testnet rent is currently far above mainnet's, so testnet fees
in this project look much larger than they would on mainnet.

## Invoice flow end to end, with Circle faucet USDC (current deployment)

Deployment: `deployments/testnet.json` (inbox
`CA6O5MJRCWZ6XTPOELHONOIRNETJLJFHT5DNYAHPRKZWZ6YRYSR4B33N`). This inbox uses
confidential USDC token `CBSFWOZVISS6M6HX5P5VRCGWTUURQGL5K7QV4QKHJYBEXJOUGADMNNZG`,
bound to our own auditor registry
`CDFVDLZGPAHCQRCQE74S47FJT7Q63EZZR2LKD2VME3H557QFBCDM6SHC`. The earlier token
(`CAHJYP5K…`) was bound to the OpenZeppelin demo registry, whose auditor
secret is published, so balances on it were readable by anyone; it is not used
any more.

1. The payer `GBCLFTLR…XUVL` received 20 USDC from Circle's faucet
   (faucet.circle.com, Stellar testnet), tx `ab24bae5960e8b9e…`.
2. Business `GD3ZFJWI…GETU` registered (proof 3.9 s), tx
   `6676a52639fb05d3788b86506ce921b9d8f5742c3401e0b0e9e849ca7d42cecc`.
3. The pool service created invoice `63beb4a3…79ac` for 1.5 USDC.
4. The payer called `pay_invoice`: `InvoicePaid` 1.49625 USDC + 0.00375 fee,
   tx `a4040030e11dcd6fa66002acfe894e9dd6b7aeaeb00437ad1a0fec3303689c93`.
   The event names the invoice id only, not the business.
5. 16 seconds later the pool service merged and paid the business with a
   confidential transfer, tx
   `e1f193f8d67c121cd475b508e47ec9800f37f87929ec95b59d5c5cabd725bd40`.
   Scanning that transaction's full XDR (70 KB) finds neither the amount as
   text nor as an i128.
6. The business's decrypted balance (`operator/src/balance.ts`): receiving
   1.49625 USDC, matching the on-chain commitment.

What stays public: the payer's 1.5 USDC payment into the inbox and the
invoice id. What is hidden: who the invoice belongs to and how much the pool
paid whom.

## Web app, end to end in a headless Chrome (2026-12-22)

Run against `deployments/testnet.json` with the app (`app/`) and the pool
service (`operator/`) running locally. Screenshots in `docs/screenshots/`.

| Step | Result |
|---|---|
| "Use a test account" | Friendbot-funded account `GAWS43FF…7HEY` with a USDC trustline, created in the browser |
| Register (auditor 1) | proof generated in the browser, 4.9 s end to end |
| (5 USDC sent to it, standing in for the Circle faucet step) | |
| Pay 1 USDC to a registered business | lands in its confidential balance |
| Pay 0.5 USDC to an account that never registered | held by the inbox; on-chain `pending` reads it |
| Pay invoice `1e2b5433…41a2` (1.2 USDC) | `InvoicePaid` 1.197; pool service paid the business by confidential transfer 16 s later (tx `3ccf726d…`) |
| Receive 2 USDC, make spendable, send 0.5 privately, withdraw 0.3 | send 8.5 s, withdraw 4.9 s (proofs in the browser); spendable balance 1.195 = 1.995 − 0.5 − 0.3 |
| Auditor page, OpenZeppelin demo's published key | 0 of 3 transfers decrypt |
| Auditor page, the business's own auditor key | 3 of 3 decrypt: 0.5, 1.197, 1.49625 USDC |

## Added features, end to end in a headless Chrome (2026-12-22, later)

| Feature | Result |
|---|---|
| Pay a registered account from the hidden balance (0.1 USDC) | confidential transfer, proof in the browser, no inbox fee |
| Pay invoice `4c4f71b7…` (0.4 USDC) from the hidden balance | confidential transfer to the pool, tx `dabd3a2427eae3ddc055fd38ceffc1f1d71db45b0fde66bc8165bcc05ba25b09`, plus a signed note to the pool service. The service decrypted 0.4 with the pool's key and paid the business confidentially 14 s later (tx `286b6fd4…`). Scanning the payment tx: no amount (as text or i128), no invoice id, no business address |
| Activity list | amounts of sent transfers now shown to their sender (0.5, 0.1, 0.4) |
| Receipt (selective disclosure) | verifier with no wallet made a request; the payer proved its 0.5 USDC transfer (2.9 s); the verifier checked it (2.4 s): "GAWS4…P7HEY sent 0.5 USDC". A receipt with one character changed: "Rejected at verify-proof" |
| Self-serve auditor key | generated in the browser, registered by the pool service as auditor id 100; `get_key(100)` on the registry returns exactly the generated public key |
| Invoices on any device | the business's SEP-53 signature returns its 3 invoices; a signature from another key gets `401 bad signature` |
| Pay from another chain, relayed from the app | Arc burn `0xa3fe5d29d15cbf6756589e3868b52fa15a14b42dd7b9950e85dc3de50d449355`; the app fetched Circle's attestation from the browser (Circle's API allows cross-origin requests) and relayed it, tx `9534ad59f37a2d4ef98d58850101e2412f86dc24e782316772662af41d5ad8a0` with `Relayed` and `DepositedPrivately` |

## Three assets: USDC, EURC, XLM (2026-12-22, evening)

Each asset has its own inbox (same contract) and its own OpenZeppelin
confidential token, all bound to our auditor registry. One pool account is
registered on all three. Addresses are in `deployments/testnet.json`.

| Asset | Inbox | Confidential token |
|---|---|---|
| USDC | `CCMI6ZP5CGMP66G3EMDBLIPHOCIZDJPY5KSTJF7KNM4OUL6Y2NRJBDZJ` | `CBSFWOZVISS6M6HX5P5VRCGWTUURQGL5K7QV4QKHJYBEXJOUGADMNNZG` |
| EURC (Circle testnet issuer `GB3Q6QDZ…ZTVO`) | `CBGQLJY7MUQPKEXNI7RNAMYFIWA74EK4LNXTSVEEH3QG5LFJRFVNZZOC` | `CBP76PW2NK3HZRMN3WSHNCHER7MSYDJMZI67VGXVLGXJVCYHRLRPTEWC` |
| XLM | `CDPN2J3FRZCV7H3BVLTFSW3Q4EDX3HFUVTSGWGMUBXEIXECOC53IWBF6` | `CCVJ3RKWS42J6CO3ZZEKV5ZE524BTRB7RRGRS3VFCFHRQQOWQUFX34YB` |

The contract's asset field was renamed from `usdc` to `asset` and all three
inboxes redeployed; a new test checks that a CCTP message relayed to a
non-USDC inbox credits nothing (30 tests).

### XLM, in a headless Chrome with a fresh test account (`GCMH5A3Z…HHP`)

| Step | Result |
|---|---|
| New test account | Friendbot XLM, USDC and EURC trustlines added automatically |
| Register for XLM | 4.9 s, proof in the browser |
| Pay 2 XLM to an account not registered for XLM | held: `pending` = 1.995 XLM on chain |
| Pay a 3 XLM invoice whose business was not registered for XLM | `InvoicePaid` 2.9925; pool service: "business not registered for XLM yet, waiting" |
| Business registers for XLM (CLI) | pool paid it out confidentially 33 s later, no other action |
| Receive 5 XLM through the inbox, make spendable, send 1 privately, withdraw 0.5, pay a 1 XLM invoice from the hidden balance | spendable 2.4875 = 4.9875 − 1 − 0.5 − 1; the pool decrypted the 1 XLM private payment and paid the business |

### USDC after the redeploy

The first test account's USDC balance still reads 0.695 spendable with no
sync warning (history replayed from `syncFromLedger`). The fresh account
registered for USDC and paid a business 0.5 USDC.

### Auditor across assets

The business auditor key decrypts 10 of 10 recent transfers: 4 in XLM, 6 in
USDC.

## Renamed to Hushfold (2026-12-22)

The product was renamed from "Private Inbox" to Hushfold. The contract crate
is now `hushfold-inbox` (struct `HushfoldInbox`); the logic is unchanged and
the same 30 tests pass. Because the rename changes the Wasm hash, the three
inboxes were redeployed so what runs on testnet matches this code. The
evidence sections above ran against the earlier deployments named there.

| Asset | Inbox (current) |
|---|---|
| USDC | `CBPGXSX7BTE2DKTA7KKTLOBFP2H53DCUEA5UFUPXSTHPHD4GQBUER4GN` |
| EURC | `CAC4CTHXNUHKB7GILH7T4DVKE4C5HVVYD76NZL2QK34ZM5PXHEUUBEDT` |
| XLM | `CAXBVB2HX6PYPVB7CRYJW4GR3SQVWP3HWFLCUZ6STLRHWA4BK2NK4N7B` |

Smoke test after redeploy: `pay` 0.1 USDC and 0.1 XLM to a registered
business, both `DepositedPrivately` 997,500.

## Live site, hushfold.vercel.app (2026-12-22)

Deployed from this repository on Vercel. Run in a real Chrome with a test
account the site created (`GD7BBVPP…DJTP7E`), XLM, proofs made in the browser:

| Step | Transaction |
|---|---|
| Test account created, Friendbot XLM, USDC and EURC trustlines | `9ac5b371…`, `e557d749…`, `bc95945f…` |
| Register for XLM (auditor 1) | `ddf819658075a33aaa745f6eb96859a14cd315b3a4d685bf783e0ba93d084cce` |
| Pay 2 XLM to a registered account through the inbox: "Paid 1.995 XLM after fee" | `192b960b9d47799255d2eb2d4d20d34585e68df7423173e7ccc8a59f13bfb4ad` |
| 3 XLM paid in to it through the inbox (from the bench account, CLI) | `949fe9be8a8c99ddca1bb16c7342e91424b49834e315fd2a5a6667b76801a38c` |
| Make it spendable | `ac20c536adffdd6e981c70eeb7a13fde79e367b4ab3f05b723dc053c6f1c328d` |
| Send 1 XLM privately | `a2198fbf5c0aea639b69f357cf5152b98194855ce74666e224367ccc9d502188` |
| Withdraw 0.5 XLM | `ee234fadec2527738fe5d02d1f4e941fc6d270cfa3dab8ea74ca55e6949dc93f` |

Decrypted spendable balance after: 1.4925 XLM = 2.9925 − 1 − 0.5. The private
send's raw transaction holds the amount in none of the three integer
encodings; the only text match for "1" is the auditor id (`"u32":1`).
Invoices are not on the live site yet: the pool service runs locally.

## Cross-chain on the current USDC inbox (2026-12-23)

| Step | Transaction |
|---|---|
| Burn 0.5 USDC on Arc testnet with a hook to inbox `CBPGXSX7…` for `GD3Z…GETU` | Arc `0x34c8f2e40c384c5fa0f416f488af204470a00dc559db8b2aeb0a4d26180c0ece` |
| Circle attestation | Iris sandbox, `complete` |
| `relay(message, attestation)` on Stellar, 7.4 s | `8d3e655799fd4b1ef7f9e6994ea6edcf5a14b6ff281be491a8b992f1e11e4db8` |

The recipient decrypted its USDC balance with its own key before and after:
5.338125 → 5.836875, so **+0.49875 USDC** (0.5 minus the 0.25% inbox fee).

A second burn of 0.3 USDC (Arc `0x52fec97b3468ed001cbf31a4be996161e0c470dd19cb39a8166fafa9f05cc1bf`)
fed the cross-chain attacks in `bench/results/attacks-2026-12-23T23-37-54-609Z.json`:
forged recipient (#13), made-up attestation (#13), forwarder front-run then
honest relay (recovered, `453973de7fa1b66699f1ea377bf81984b745173ecb76f077273c4b03ecfe4b61`),
replay (#12).

## Fee sponsor on the live site (2026-12-24)

On https://hushfold.vercel.app, the December 22 test account `GD7BBVPP74ONCPYXCDZFII4TGVSE7K34ZBK5FNAYH3R447RYXQDJTP7E`
hid 1 XLM from its public balance. Both transactions were signed by the account and
fee-bumped by the Hushfold sponsor `GDWJ4YZ5JKFWSL3JAUOHRTN3X4YEHOR2VSME3YYMODOTFKAC5YLGPFG7`
(Horizon `fee_account`):

| Step | Transaction | Fee paid by sponsor |
|---|---|---|
| Deposit 1 XLM into the hidden balance | [`9ad8b877`](https://stellar.expert/explorer/testnet/tx/9ad8b877cdd4639beb1e52d2d64b1ec9995c26a6ccf03a9e4ffc2ebfac0c93f4) | 0.0027736 XLM |
| Make it spendable (merge) | [`996723df`](https://stellar.expert/explorer/testnet/tx/996723df8d151c0a6fddb7c4b7609628d56b95e303daf1c100324be584e4426e) | 0.0004314 XLM |

The account's public XLM went from 9,979.4212807 to 9,978.4212807: exactly the
1 XLM hidden, nothing for fees. The proof run's step 12 shows the same with an
account that holds 0 XLM throughout.

## Proof run and attacks against the live site (2026-12-24)

With `hushfold.vercel.app` reachable from the test machine, the proof run and
the attack scripts were pointed at the live API (`https://hushfold.vercel.app/api`):

| Run | Result | File |
|---|---|---|
| `POOL_URL=https://hushfold.vercel.app/api npm run proof` | 12 of 12 steps; both invoices paid out by the live invoice service 16 s after payment; the 0-XLM account's fees paid by the live sponsor | [`proof-XLM-2026-12-24T13-08-16-927Z.json`](../bench/results/proof-XLM-2026-12-24T13-08-16-927Z.json) (an earlier identical run, 13:04, was replaced so the file records the service address) |
| `POOL_SERVICE_URL=https://hushfold.vercel.app/api npm run attack` | 9 of 9 refused (contracts and the live invoice service) | [`attacks-2026-12-24T13-05-00-199Z.json`](../bench/results/attacks-2026-12-24T13-05-00-199Z.json) |
| `POOL_SERVICE_URL=https://hushfold.vercel.app/api npm run attack:sponsor` | 11 of 11 refused (the live fee sponsor) | [`attacks-2026-12-24T13-05-18-628Z.json`](../bench/results/attacks-2026-12-24T13-05-18-628Z.json) |

## Every action through the live wallet screens (2026-12-24)

A browser test (`e2e/wallet_e2e.py`, kept outside the repository) drove two fresh
test accounts through the one-column wallet on https://hushfold.vercel.app,
at desktop width, with proofs made in the browser. Every fee below was paid
by the Hushfold sponsor (Horizon `fee_account`).

| Who | Action | Transaction |
|---|---|---|
| Payer | Register (XLM) | [`849919e5`](https://stellar.expert/explorer/testnet/tx/849919e5d8e70d94caf5ed98136db5477fc9eb3af2fd7893501a9d6ddaadb627) |
| Payer | Hide 5 XLM | [`84cb81b3`](https://stellar.expert/explorer/testnet/tx/84cb81b3ac115d357236ab26e7cf922a540e7f7a00891bca257b172c563be480) |
| Payer | Send 1 XLM privately to the business | [`e61070c8`](https://stellar.expert/explorer/testnet/tx/e61070c87cbdab3f33c369b84dd658a950082b14a3c7a6e5faa2cbe3788bbe98) |
| Payer | Pay the business's 1 XLM invoice from the sealed balance | [`b54cf8ff`](https://stellar.expert/explorer/testnet/tx/b54cf8ff146b6c0133b3f232214f8cf5861b4237beedd00bf5b31529912ae8ba) |
| Payer | Withdraw 0.5 XLM | [`64693c59`](https://stellar.expert/explorer/testnet/tx/64693c594096fa0f3fed16bff5df07eb59ade703aa159fe72b37794dc9e60a89) |
| Business | Register | [`e9e97e30`](https://stellar.expert/explorer/testnet/tx/e9e97e301fd6bc3dd027f376ed8163a31dd9c4df3beaf82b6b4337e5b86f3f8f) |

The business made a receipt request, the payer answered with a receipt, and the
business's screen showed "Verified: … sent 1 XLM in transaction b54cf8…". The
invoice service marked the invoice paid out, and the business's sealed balance
read 1.9975 XLM (1 from the private send, 0.9975 from the invoice after the
0.25% fee).

## Two computers on the live site (2026-12-25)

The builder tested https://hushfold.vercel.app by hand on two computers, each with its own
test account: computer 1 `GD7BBVPP…TP7E` and computer 2 `GCRRLH3Q…TTHS`, both in XLM.
Every Hushfold transaction below had its fee paid by the sponsor `GDWJ4Y…PFG7`
(Horizon `fee_account`).

| Computer | Action | Transaction |
|---|---|---|
| 1 | Hide XLM: deposit, then make it spendable | [`c034b397`](https://stellar.expert/explorer/testnet/tx/c034b3977be8238ee7da77ba25fb120e39bb922c9b5dfe0f0c88db42e3732d8e) then [`21dd77ad`](https://stellar.expert/explorer/testnet/tx/21dd77ad6469456225c91ea26546f2a95164fba97f4c310f1acefb923f7f0406) |
| 2 | Register (XLM) | [`5afe1d5e`](https://stellar.expert/explorer/testnet/tx/5afe1d5e8ca03b9695b8d40db174cd3750df1cabbd683d300bda6c687d19ff8e) |
| 1 | Send 5 XLM privately to computer 2 (the explorer shows `confidential_transfer(sender, receiver, bytes)` and no amount) | [`6001b79b`](https://stellar.expert/explorer/testnet/tx/6001b79b583e99a3f01dd9ab30609d742e1bf267321d1b2578935361fe6abfd5) |
| 2 | Make the 5 XLM spendable; the wallet then read 5 XLM | [`8002908d`](https://stellar.expert/explorer/testnet/tx/8002908dc4ec459a0c1f182576622ab3fcf765c4e1d958006ff453a551f87924) |
| 1 | Pay computer 2's 4 XLM invoice from the sealed balance (3.99 XLM after the 0.25% fee) | [`b5d25556`](https://stellar.expert/explorer/testnet/tx/b5d255562295c94e6ae391e2197f5141a074a791b934a4b40708c7509deb1ff1) |
| Invoice service | Pay computer 2 by confidential transfer, 20 s after the payment | [`44acb1dd`](https://stellar.expert/explorer/testnet/tx/44acb1dd849ab9381d7236ae5c95bc74c59e0bf19f8f1e2ecb01bffa72f29834) |
| 2 | Make the payout spendable; the wallet then read 8.99 XLM | [`f225b101`](https://stellar.expert/explorer/testnet/tx/f225b10170e50bbd2dcc85a2a7d0042079a2e7a62ea64561e3be95b68af78b7a) |
| 1 | Withdraw 1 XLM to the public balance | [`3f64423e`](https://stellar.expert/explorer/testnet/tx/3f64423eaf77e6149acffa4f44924e86ee2c893df201c31c3037aa8fcdb1fec6) |

Computer 2 made a receipt request on the Prove page, computer 1 answered it
with a receipt for the 5 XLM payment, and computer 2's screen showed it verified.

A double click on computer 1 paid the invoice a second time, after it was paid out
([`4f15aa3d`](https://stellar.expert/explorer/testnet/tx/4f15aa3db791bc7ef18a414bb96020a15a0292289f9d67607794203dd5bf3d98), 1 XLM). The invoice service refused to pay the business
twice. The wallet now checks that an invoice is still open before paying it and
hides the Pay button once it is paid.
