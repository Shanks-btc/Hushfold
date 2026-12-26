# Third-party code in the Hushfold website

Hushfold's own code is under the [MIT licence](LICENSE). The website that is
built from it and served at hushfold.vercel.app also bundles code from other
projects, under their own licences. The full source of Hushfold, and of each
package below, is public, so the built site can be rebuilt and modified.

| Package | Licence | Used for |
|---|---|---|
| `@creit.tech/stellar-wallets-kit` | MIT | the wallet picker and its common wallet API |
| `@stellar/freighter-api` | Apache-2.0 | Freighter (Varial), through the kit |
| `@lobstrco/signer-extension-api` | GPL-3.0 (as its package states) | LOBSTR, through the kit |
| `@creit.tech/xbull-wallet-connect` | no licence in its npm package; Nethermind's Stellar Private Payments docs assess it as AGPL | xBull, through the kit |
| `stellar-private-payments` | Apache-2.0 (SDK); its circuits are LGPL, shipped with their notice and source bundle under `/vendor/spp/dist/circuits/` | the private pools |
| `stellar-confidential-token-sdk` | MIT | sealed balances, proofs, receipts and view keys |
| `qrcode` | MIT | QR codes for payment and claim links |

Because the LOBSTR and xBull connectors are copyleft, the bundled website as a
whole is distributed under terms compatible with GPL-3.0 and AGPL-3.0: its
complete corresponding source is this repository plus the packages above, at
the versions pinned in `app/package-lock.json`. Hushfold's own files remain
MIT and can be reused under MIT on their own. To build the site without either
connector, remove its module from `app/lib/wallets.ts`.
