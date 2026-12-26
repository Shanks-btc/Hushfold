# Stellar Private Payments SDK, with one Hushfold addition

Built from NethermindEth/stellar-private-payments at the commit in `BASE_COMMIT`
(package version 0.5.0, the version on npm), with `hushfold-note-witness.patch`
applied: a `noteWitness(commitments)` method on `PrivatePool` that returns the
selected notes' circuit inputs (private key, blinding, Merkle path, nullifier,
amount), built exactly as the SDK builds them for selective disclosure, without
proving. Hushfold's own proof-of-funds circuit (`circuits/hushfoldFunds.circom`)
takes those inputs. The values stay in the user's browser.

Everything else (circuits, proving keys, their LGPL notice and source bundle,
the JS facade) comes unchanged from the npm package. `app/scripts/prepare.mjs`
copies the npm package, then lays these files over it.

To rebuild: check out the base commit, apply the patch, run
`npm run build --prefix sdk/web`, and copy `sdk/web/dist/*.{js,wasm,d.ts}` and
`sdk/web/dist/workers/` here.

Licence: Apache-2.0, as the upstream SDK. Modified by Hushfold (the patch above).
