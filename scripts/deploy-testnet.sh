#!/usr/bin/env bash
# Deploys the Private Inbox contract to testnet and writes deployments/testnet.json.
#
# Needs the Stellar CLI and two `stellar keys` identities:
#   ADMIN  pays for the deploy and becomes the inbox admin
#   POOL   the operator's pool account for invoice payments
# The confidential USDC token and its auditor registry are deployed separately
# (see docs/deploy.md); pass them in CTOKEN and AUDITOR_REGISTRY.
set -euo pipefail
ADMIN=${ADMIN:?stellar keys identity for the admin}
POOL=${POOL:?stellar keys identity for the pool account}
CTOKEN=${CTOKEN:?confidential USDC token contract id}
AUDITOR_REGISTRY=${AUDITOR_REGISTRY:?auditor registry contract id}
VERIFIER=${VERIFIER:?UltraHonk verifier contract id}
FEE_BPS=${FEE_BPS:-25}
TREASURY=${TREASURY:-$ADMIN}
NET=testnet
USDC=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA         # Circle testnet USDC
FORWARDER=CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ    # Circle CctpForwarder (testnet)
TRANSMITTER=CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY  # Circle MessageTransmitter (testnet)

cd "$(dirname "$0")/.."
stellar contract build --package private-inbox >/dev/null
POOL_ADDR=$(stellar keys address "$POOL")
LEDGER=$(curl -s https://soroban-testnet.stellar.org -X POST -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}' | sed -E 's/.*"sequence":([0-9]+).*/\1/')
INBOX=$(stellar contract deploy --wasm target/wasm32v1-none/release/private_inbox.wasm \
  --source "$ADMIN" --network $NET -- \
  --admin "$ADMIN" --usdc $USDC --ctoken "$CTOKEN" --forwarder $FORWARDER --transmitter $TRANSMITTER \
  --pool "\"$POOL_ADDR\"" --fee_bps "$FEE_BPS" --treasury "$TREASURY" | tail -1)

mkdir -p deployments
cat > deployments/testnet.json <<JSON
{
  "network": "testnet",
  "rpcUrl": "https://soroban-testnet.stellar.org",
  "horizonUrl": "https://horizon-testnet.stellar.org",
  "networkPassphrase": "Test SDF Network ; September 2015",
  "deployedAtLedger": $LEDGER,
  "inbox": "$INBOX",
  "usdc": "$USDC",
  "usdcIssuer": "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  "ctoken": "$CTOKEN",
  "verifier": "$VERIFIER",
  "auditorRegistry": "$AUDITOR_REGISTRY",
  "defaultAuditorId": 1,
  "pool": "$POOL_ADDR",
  "feeBps": $FEE_BPS,
  "cctp": { "forwarder": "$FORWARDER", "transmitter": "$TRANSMITTER", "stellarDomain": 27 }
}
JSON
echo "inbox $INBOX"; echo "wrote deployments/testnet.json"
