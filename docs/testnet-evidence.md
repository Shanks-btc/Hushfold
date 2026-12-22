# Testnet evidence

Everything below ran on Stellar testnet and Arc testnet on 2026-12-22 and can
be checked on a block explorer.

## Contracts

| What | Address |
|---|---|
| Private Inbox | `CD4UUXG4RFGM5K3SLURWA7EYCUFUNN2LRMPQX3DHTAWNLMAJXZ7BK5GL` |
| Confidential USDC (OpenZeppelin confidential token, via the demo factory) | `CAHJYP5KFRKMHJ7Y4GKK4XLG26OK4MIJZ7FRAYTUSGY6N45DF7ZXCXO5` |
| Testnet USDC (Circle) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Circle CctpForwarder | `CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ` |
| Circle MessageTransmitter | `CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY` |

## Runs

| Flow | Arc burn | Result on Stellar |
|---|---|---|
| Direct payment, 0.2 USDC to a registered account | `0x3443b33a17487dd172d8368c6effad265f2a899386922a0ac79fee9e55f3c851` | `DepositedPrivately` 1,995,000 (0.1995 USDC) + 5,000 fee; recipient has no USDC trustline |
| Front-run attack: Circle's forwarder called directly by a third party | `0x7c8e971cf9e04d324ea2ce440250ad4dc8de2f6344e1968c4e1462d6fd8468ae` | 2,000,000 minted to the inbox, nobody credited (the hole) |
| Recovery: `relay` with the same message | same | Inbox verified Circle's two attester signatures on chain, credited 1,995,000 to the right account |
| Replay of the same message | same | refused, `Error(Contract, #7)` AlreadyCredited |
| Invoice payment (opaque id `7a…7a`, no business address in the message) | `0xdb4ba8c829acec3b3efbfcfeac06bbdaf157f7dcb1e7193553f3a2663a4e3407` | `InvoicePaid` 1,995,000 into the pool account's confidential balance |

After the runs the inbox held 0 USDC and `held_total` was 0. The recipient's
decrypted confidential receiving balance rose from 29,945,000 to 33,935,000,
exactly the two credits.

## Fees

One `relay` simulated at 25.0 XLM resource fee on testnet (2,140 bytes
written). An earlier build that extended storage lifetimes to 120 days
simulated at 32,885 XLM: testnet rent is far above mainnet's. See
`scripts/fee-compare.mjs`, which simulates the same 224-byte new entry on both
networks: 15.25 XLM on testnet, 0.044 XLM on mainnet (2026-12-22).
