#!/usr/bin/env bash
# Deploys one Private Inbox for one asset on testnet and records it in
# deployments/testnet.json (assets[] entry, created or replaced).
#
#   ADMIN=<id> POOL=<id> CODE=USDC ISSUER=G... CTOKEN=C... ./scripts/deploy-testnet.sh
#   ADMIN=<id> POOL=<id> CODE=XLM CTOKEN=C... ./scripts/deploy-testnet.sh      (native)
#
# ADMIN and POOL are `stellar keys` identities. CTOKEN is the confidential
# token wrapping the asset, deployed through the OpenZeppelin confidential
# token factory with our auditor registry (see docs/deploy.md). The treasury
# (default ADMIN) needs a trustline to the asset to receive fees.
set -euo pipefail
ADMIN=${ADMIN:?stellar keys identity for the admin}
POOL=${POOL:?stellar keys identity for the pool account}
CODE=${CODE:?asset code: USDC, EURC or XLM}
CTOKEN=${CTOKEN:?confidential token contract id}
ISSUER=${ISSUER:-}
FEE_BPS=${FEE_BPS:-25}
TREASURY=${TREASURY:-$ADMIN}
NET=testnet
FORWARDER=CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ    # Circle CctpForwarder (testnet)
TRANSMITTER=CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY  # Circle MessageTransmitter (testnet)

cd "$(dirname "$0")/.."
if [ "$CODE" = "XLM" ]; then ASSET=native; else ASSET="$CODE:${ISSUER:?ISSUER is required for $CODE}"; fi
SAC=$(stellar contract id asset --asset "$ASSET" --network $NET)
stellar contract build --package private-inbox >/dev/null
POOL_ADDR=$(stellar keys address "$POOL")
LEDGER=$(curl -s https://soroban-testnet.stellar.org -X POST -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}' | sed -E 's/.*"sequence":([0-9]+).*/\1/')
# Only USDC can arrive through CCTP; for other assets a relay mints nothing to
# the inbox and fails with NothingReceived.
INBOX=$(stellar contract deploy --wasm target/wasm32v1-none/release/private_inbox.wasm \
  --source "$ADMIN" --network $NET -- \
  --admin "$ADMIN" --asset "$SAC" --ctoken "$CTOKEN" --forwarder $FORWARDER --transmitter $TRANSMITTER \
  --pool "\"$POOL_ADDR\"" --fee_bps "$FEE_BPS" --treasury "$TREASURY" | tail -1)

python3 - "$CODE" "$ISSUER" "$SAC" "$CTOKEN" "$INBOX" "$LEDGER" "$FEE_BPS" "$POOL_ADDR" <<'PY'
import json, os, sys
code, issuer, sac, ctoken, inbox, ledger, fee, pool = sys.argv[1:]
path = "deployments/testnet.json"
d = json.load(open(path)) if os.path.exists(path) else {}
d.update({
  "network": "testnet",
  "rpcUrl": "https://soroban-testnet.stellar.org",
  "horizonUrl": "https://horizon-testnet.stellar.org",
  "networkPassphrase": "Test SDF Network ; September 2015",
  "verifier": "CCKP6V2F4JAGQKWI6MR6VMD5Q724ZQR54XIF4PVDRQAYMQQ2F34TB2EF",
  "auditorRegistry": "CDFVDLZGPAHCQRCQE74S47FJT7Q63EZZR2LKD2VME3H557QFBCDM6SHC",
  "defaultAuditorId": 1,
  "pool": pool,
  "cctp": {"forwarder": "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
           "transmitter": "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY", "stellarDomain": 27},
})
prev = next((a for a in d.get("assets", []) if a["code"] == code and a["ctoken"] == ctoken), None)
entry = {"code": code, "issuer": issuer or None, "sac": sac, "ctoken": ctoken, "inbox": inbox,
         "deployedAtLedger": int(ledger), "feeBps": int(fee), "decimals": 7, "crossChain": code == "USDC",
         # Balances are rebuilt from the confidential token's events: keep the
         # earliest ledger this token was used from, across inbox redeploys.
         "syncFromLedger": prev["syncFromLedger"] if prev and "syncFromLedger" in prev else int(ledger) - 10}
d["assets"] = [a for a in d.get("assets", []) if a["code"] != code] + [entry]
order = {"USDC": 0, "EURC": 1, "XLM": 2}
d["assets"].sort(key=lambda a: order.get(a["code"], 9))
for k in ["inbox", "usdc", "usdcIssuer", "ctoken", "deployedAtLedger", "feeBps"]:
    d.pop(k, None)
json.dump(d, open(path, "w"), indent=2)
print(f"{code}: inbox {inbox}")
PY
