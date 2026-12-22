# Testnet evidence

Everything below ran on Stellar testnet on 2026-12-22 and can be checked on a
block explorer (stellar.expert, testnet).

## Contracts

| What | Address |
|---|---|
| Private Inbox (current) | `CDKHMQMMPZPDYHP7BIK25EXKLVMHPI5PGEYMIFIWQYSQTEBPM2YVSNL4` |
| Private Inbox (earlier Stellar-only build, same pending/claim/withdraw code) | `CCPXPSHHNQVXPGQND5X7626L2KVGTTWCS7KXN5WQKRZELYSQ5VNZJDP2` |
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
