# CLI wallet run on testnet (2026-12-24)

Two fresh wallets (alice, bob) and a verifier (carol), every command for real
on Stellar testnet with `operator/src/cli.ts`. Long request and receipt codes
are cut short here. Wallet keys stay in `operator/data/wallets/` (not committed).

Checks on this run:

- bob's balance adds up: 3.2154321 received privately − 1 withdrawn = **2.2154321** spendable, plus **1.995** received through the inbox (2 minus the 0.25% fee).
- The private send `9b7b78ae…` was scanned the same way as the bench: the amount 3.2154321 is **not** in the transaction.
- carol's receipt check confirmed **3.2154321 XLM** for that one payment; the same receipt with one character of its proof changed was **refused at verify-proof**.

```
$ npm run hushfold -- new --wallet alice
New testnet wallet "alice": GDER3LJ6ZDPQ2A6E6PD2I3GLHGPYR4MXHQLOVEJTEZ2E2XWT5KE6FO62
Funded with 10,000 test XLM; USDC and EURC trustlines added (tx 710f7b5a7f2d…).
Key saved to data/wallets/alice.json (only you can read it).
Test USDC and EURC: https://faucet.circle.com (network "Stellar").

$ npm run hushfold -- new --wallet bob
New testnet wallet "bob": GC3QZEGMRSDDYQ3PJCUHO2ZVACIMBGIZ77F6YYBFZGBX6Z5KGD3HVFS6
Funded with 10,000 test XLM; USDC and EURC trustlines added (tx f849a2f7cacb…).
Key saved to data/wallets/bob.json (only you can read it).
Test USDC and EURC: https://faucet.circle.com (network "Stellar").

$ npm run hushfold -- register --wallet alice --asset XLM
Registered for hidden XLM with auditor 1 in 6.1 s: ec27aa72c7f8fa08d4387e400d35c99c8ccadcab16a74d37eaa91a89e0fff29a  https://stellar.expert/explorer/testnet/tx/ec27aa72c7f8fa08d4387e400d35c99c8ccadcab16a74d37eaa91a89e0fff29a

$ npm run hushfold -- register --wallet bob --asset XLM
Registered for hidden XLM with auditor 1 in 3.9 s: fb3f0a58f536ec2b386cdafbe15b5f1ee43e4742a324e1e495fcc66a92d82a83  https://stellar.expert/explorer/testnet/tx/fb3f0a58f536ec2b386cdafbe15b5f1ee43e4742a324e1e495fcc66a92d82a83

$ npm run hushfold -- hide 20 --wallet alice --asset XLM
Hid 20 XLM. Hidden spendable balance now 20 XLM.
  deposit (amount moved in is public): 594dde046a30033969aeb2fe45bb1b3cb959ac681f39a80b8b09962dfde5edbe  https://stellar.expert/explorer/testnet/tx/594dde046a30033969aeb2fe45bb1b3cb959ac681f39a80b8b09962dfde5edbe
  made spendable: 7ca09b600a9e1f52d363589c409177cd19f5249b7a66cd308b529e85bf8a2b36  https://stellar.expert/explorer/testnet/tx/7ca09b600a9e1f52d363589c409177cd19f5249b7a66cd308b529e85bf8a2b36

$ npm run hushfold -- send GC3QZEGMRSDDYQ3PJCUHO2ZVACIMBGIZ77F6YYBFZGBX6Z5KGD3HVFS6 3.2154321 --wallet alice --asset XLM
Sent 3.2154321 XLM privately to GC3QZEGMRSDDYQ3PJCUHO2ZVACIMBGIZ77F6YYBFZGBX6Z5KGD3HVFS6 in 7.3 s (proof made here).
  9b7b78ae6cd4bbe79755fb0bab976f60315e9017d9400ce39e45b6df62888193  https://stellar.expert/explorer/testnet/tx/9b7b78ae6cd4bbe79755fb0bab976f60315e9017d9400ce39e45b6df62888193
  On chain: sender and recipient are visible, the amount is not.

$ npm run hushfold -- merge --wallet bob --asset XLM
Received XLM is now spendable: e9eb7b011d9d163d33206f6f5dfe2856aa9ff0aad23b42a283c448f7e36af03f  https://stellar.expert/explorer/testnet/tx/e9eb7b011d9d163d33206f6f5dfe2856aa9ff0aad23b42a283c448f7e36af03f

$ npm run hushfold -- withdraw 1 --wallet bob --asset XLM
Withdrew 1 XLM to your public balance (this amount is public): 297ce83c9dd83d610a538c4b0c3928316ec4e7d174874188fbf2fcb0ea7db6ab  https://stellar.expert/explorer/testnet/tx/297ce83c9dd83d610a538c4b0c3928316ec4e7d174874188fbf2fcb0ea7db6ab

$ npm run hushfold -- pay GC3QZEGMRSDDYQ3PJCUHO2ZVACIMBGIZ77F6YYBFZGBX6Z5KGD3HVFS6 2 --wallet alice --asset XLM
Paid 1.995 XLM to GC3QZEGMRSDDYQ3PJCUHO2ZVACIMBGIZ77F6YYBFZGBX6Z5KGD3HVFS6 after the 0.25% fee: it is in their hidden balance.
  3c4edb1dee3bb2e814963cfbb8a69f369c1757b71c269130cf8a44ab7d06e9cb  https://stellar.expert/explorer/testnet/tx/3c4edb1dee3bb2e814963cfbb8a69f369c1757b71c269130cf8a44ab7d06e9cb

$ npm run hushfold -- balance --wallet bob
GC3QZEGMRSDDYQ3PJCUHO2ZVACIMBGIZ77F6YYBFZGBX6Z5KGD3HVFS6

asset   public          hidden spendable   hidden received
USDC    0.0000000       not registered     
EURC    0.0000000       not registered     
XLM     10000.9741960   2.2154321          1.995

Hidden balances are decrypted here, on this machine. On chain they are commitments.

$ npm run hushfold -- request --wallet carol
pi-request:eyJwUiI6eyJ4IjoiMHgxNzQ2OGFkYWU1ZDMwOTJkMDYyNGZjZ… (request code)

$ npm run hushfold -- receipt 9b7b78ae6cd4bbe79755fb0bab976f60315e9017d9400ce39e45b6df62888193 <request> --wallet bob
pi-receipt:eyJjaXJjdWl0SWQiOiJkaXNjbG9zZV9yZWNpcGllbnQiLCJyZ… (receipt code, 43903 characters)

$ npm run hushfold -- check pi-receipt:eyJjaXJjdWl0SWQiOiJkaXNjbG9zZV9yZWNpcGll… --wallet carol
Receipt verified against the chain: 3.2154321 XLM in that payment.

# the same receipt with one character of its proof changed:
$ npm run hushfold -- check pi-receipt:eyJjaXJjdWl0SWQiOiAiZGlzY2xvc2VfcmVjaXBp… --wallet carol
error: receipt refused at verify-proof
```
