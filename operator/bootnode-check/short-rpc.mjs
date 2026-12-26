// An RPC proxy that pretends to keep only the last KEEP ledgers of events, the way the public RPC
// refuses ledgers older than its retention window. Everything else is passed through.
import http from "node:http";
const UP = "https://soroban-testnet.stellar.org";
const KEEP = Number(process.env.KEEP ?? 400);
const cursorLedger = (c) => Number(BigInt(c.split("-")[0]) >> 32n);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS", "cross-origin-resource-policy": "cross-origin" };
const up = async (body) => (await fetch(UP, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
let refused = 0;
http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  let raw = ""; for await (const c of req) raw += c;
  const body = JSON.parse(raw);
  const latest = (await up({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" })).result.sequence;
  const oldest = latest - KEEP;
  let out;
  if (body.method === "getHealth") out = { jsonrpc: "2.0", id: body.id, result: { status: "healthy", latestLedger: latest, oldestLedger: oldest, ledgerRetentionWindow: KEEP } };
  else if (body.method === "getEvents") {
    const p = body.params ?? {};
    const start = p.pagination?.cursor ? cursorLedger(p.pagination.cursor) : p.startLedger;
    if (start < oldest) { refused++; out = { jsonrpc: "2.0", id: body.id, error: { code: -32600, message: `startLedger must be within the ledger range: ${oldest} - ${latest}` } }; }
    else { out = await up(body); if (out.result) out.result.oldestLedger = oldest; }
  } else out = await up(body);
  res.writeHead(200, { "content-type": "application/json", ...cors });
  res.end(JSON.stringify(out));
}).listen(4322, () => console.log("short rpc on 4322, keeps", KEEP));
process.on("SIGTERM", () => { console.log("refused old getEvents:", refused); process.exit(0); });
