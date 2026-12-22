# Testnet evidence

Everything below ran on Stellar testnet on 2026-12-22 and can be checked on a
block explorer (stellar.expert, testnet).

## Contracts

| What | Address |
|---|---|
| Private Inbox | `CCPXPSHHNQVXPGQND5X7626L2KVGTTWCS7KXN5WQKRZELYSQ5VNZJDP2` |
| Confidential USDC (OpenZeppelin confidential token, deployed through the OpenZeppelin demo factory) | `CAHJYP5KFRKMHJ7Y4GKK4XLG26OK4MIJZ7FRAYTUSGY6N45DF7ZXCXO5` |
| Testnet USDC (Circle, issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |

Inbox settings: fee 25 bps (0.25%), pool account
`GDGCJH7EESJNOHG624ODOLFFRO37DVYXQTDLTTNRYGLDQKMJY6PDC4ZH` (registered with the
confidential token).

## Runs

| Flow | Result |
|---|---|
| `pay` 0.3 USDC to a registered account (`GD4CW3JP…SXDN`) | `DepositedPrivately` 2,992,500 + 7,500 fee. Recipient has no USDC trustline. |
| `pay` 0.3 USDC to an account that never registered (`GC6CLBDG…BVTX`) | `HeldPending` 2,992,500; `pending` returns 2,992,500 |
| That account registers (register proof 8.1 s, tx `27781ca6646dca84eb63b8a21a16b4964a8202f14a1cd266faa41af4085b9814`), then a third party calls `claim` | `Claimed` 2,992,500; its decrypted confidential balance is 2,992,500 |
| `pay_invoice` 0.3 USDC, invoice id `7a…7a` (no business address on chain) | `InvoicePaid` 2,992,500 into the pool account's confidential balance |
| `pay` 0.2 USDC to an unregistered account (`GAJ4LJGG…WALP`), which then calls `withdraw_pending` | `PendingWithdrawn` 1,995,000, received as plain USDC |

After the runs: inbox USDC balance 0 apart from nothing held, `held_total` 0.
The registered recipient's decrypted receiving balance rose by exactly
2,992,500 (33,935,000 → 36,927,500).

Not shown here: refusing a withdrawal of someone else's pending credit is
covered by the unit test `only_the_recipient_can_withdraw_their_pending_credit`.

## Fees

`scripts/fee-compare.mjs` simulates the same new 224-byte storage entry on
testnet and mainnet: 15.25 XLM on testnet, 0.044 XLM on mainnet
(2026-12-22). Testnet rent is currently far above mainnet's, so testnet fees
in this project look much larger than they would on mainnet.
