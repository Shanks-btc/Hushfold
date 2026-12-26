/**
 * A bootnode for the private pools, in the JSON-RPC shape the Stellar Private
 * Payments SDK expects (getEvents and getLatestLedger only). The public RPC
 * keeps about 7 days of events; pool wallets rebuild their notes from every
 * event since the pools were deployed. This serves the archived events up to
 * five days before the archive's tip, then answers -32002 with `fromLedger`,
 * and the SDK carries on from the main RPC.
 *
 * Trust: like any bootnode it could withhold events. It can't fake a note: a
 * note is only spendable with a proof against the pool's on-chain Merkle root,
 * so a wrong history makes a spend fail, it can't move money.
 */
import { archiveMeta, readArchive, syncContract, tokenContracts, type RawEvent } from "@/lib/server/archive";
import { options } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const OPTIONS = options;

const CUTOFF_LEDGERS = Number(process.env.BOOTNODE_CUTOFF_LEDGERS ?? 5 * 17_280); // five days of ledgers; smaller only in tests
const cors = { "access-control-allow-origin": "*", "content-type": "application/json" };
const reply = (id: unknown, body: Record<string, unknown>) => new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, ...body }), { headers: cors });
const fail = (id: unknown, code: number, message: string, data?: unknown) => reply(id, { error: { code, message, ...(data ? { data } : {}) } });
const cursorLedger = (c: string) => Number(BigInt(c.split("-")[0]!) >> 32n);
const cursorAt = (ledger: number) => `${(BigInt(ledger) << 32n).toString().padStart(19, "0")}-0000000000`;

async function tip(ids: string[]): Promise<number> {
  const followed = tokenContracts().filter((t) => ids.includes(t.contract));
  let low = Number.MAX_SAFE_INTEGER;
  for (const t of followed) {
    let m = await archiveMeta(t.contract);
    if (Date.now() - m.updatedAt > 60_000) m = await syncContract(t.contract, t.from).catch(() => m);
    low = Math.min(low, m.through);
  }
  return low;
}

export async function POST(req: Request) {
  let body: { id?: unknown; method?: string; params?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return fail(null, -32700, "parse error");
  }
  const { id, method, params = {} } = body;
  const followed = new Set(tokenContracts().map((t) => t.contract));
  if (method === "getLatestLedger") {
    const t = await tip([...followed]);
    return reply(id, { result: { id: "", protocolVersion: 23, sequence: t } });
  }
  if (method !== "getEvents") return fail(id, -32601, "only getEvents and getLatestLedger");

  const filters = (params.filters as { contractIds?: string[] }[] | undefined) ?? [];
  const ids = [...new Set(filters.flatMap((f) => f.contractIds ?? []))];
  if (!ids.some((c) => followed.has(c))) return fail(id, -32602, "this bootnode follows none of these contracts");
  if (!ids.every((c) => followed.has(c))) return fail(id, -32004, "this bootnode doesn't follow every requested contract");
  const pagination = (params.pagination as { cursor?: string; limit?: number } | undefined) ?? {};
  const limit = Math.min(Math.max(Number(pagination.limit ?? 100), 1), 1000);
  const top = await tip(ids);
  const cutoff = top - CUTOFF_LEDGERS;
  const start = pagination.cursor ? cursorLedger(pagination.cursor) : Number(params.startLedger ?? 0);
  if (start >= cutoff) return fail(id, -32002, "Continue syncing on your RPC endpoint", { reason: "retention_threshold", fromLedger: cutoff });

  const all: RawEvent[] = [];
  for (const c of ids) all.push(...(await readArchive(c, start, cutoff - 1)).events);
  const after = pagination.cursor ? all.filter((e) => e.id > pagination.cursor!) : all;
  after.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const page = after.slice(0, limit);
  const cursor = page.length === limit ? page[page.length - 1]!.id : cursorAt(cutoff);
  return reply(id, {
    result: { events: page, latestLedger: top, latestLedgerCloseTime: "0", oldestLedger: Math.min(...tokenContracts().filter((t) => ids.includes(t.contract)).map((t) => t.from)), oldestLedgerCloseTime: "0", cursor },
  });
}
