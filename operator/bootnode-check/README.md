# Bootnode check

Proves that a wallet can rebuild its private-pool notes after the RPC has dropped the events
(the public RPC keeps about 7 days). `short-rpc.mjs` is an RPC proxy that keeps only the last
`KEEP` ledgers and refuses older `getEvents` exactly as the RPC does. The test deposits into the
XLM pool, waits until the deposit is older than that, then opens the same wallet in fresh browsers
through Hushfold's `/api/bootnode` (it should find the note) and without it (it should fail).

```sh
# the app, with the bootnode's hand-off point 40 ledgers back instead of five days
cd app && BOOTNODE_CUTOFF_LEDGERS=40 npm run dev
# in operator/bootnode-check
node server.mjs & KEEP=60 node short-rpc.mjs & KEEP=60 node bootnode-test.mjs
```

Result: `docs/bootnode-check.json`.
