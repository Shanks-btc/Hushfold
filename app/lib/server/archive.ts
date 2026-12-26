/**
 * Hushfold's event archive. A Stellar RPC node keeps only about 7 days of
 * contract events, and a confidential balance is rebuilt from every event since
 * the account registered. This stores the raw events of the three confidential
 * tokens, exactly as the RPC returned them, so a wallet can still rebuild its
 * balance (and an auditor or view-key holder its history) after they age out.
 *
 * Trust: none needed. Wallets parse these with the same decoder as RPC events,
 * and the SDK re-commits the rebuilt balance against the points stored on chain;
 * an archive that dropped, changed or invented an event makes that check fail.
 */
import { ASSETS, DEPLOYMENT as D } from "@/lib/config";
import POOLS from "@/lib/pool-deployment.json";
import { getStore } from "./store";

export interface RawEvent {
  id: string;
  ledger: number;
  txHash: string;
  [k: string]: unknown;
}
interface Meta {
  cursor: string | null;
  pages: number;
  count: number;
  /** Ledger the archive is complete through. */
  through: number;
  updatedAt: number;
}

const PAGE = 300;
const key = (c: string, s: string) => `hf:arch:${c}:${s}`;

async function rpc<T>(method: string, params: unknown): Promise<T> {
  const r = await fetch(D.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
  });
  const j = (await r.json()) as { result?: T; error?: { message: string } };
  if (!j.result) throw new Error(`rpc ${method}: ${j.error?.message ?? r.status}`);
  return j.result;
}
const cursorLedger = (c: string) => Number(BigInt(c.split("-")[0]!) >> 32n);

const poolFrom = Math.min(...POOLS.pools.map((p) => p.deploymentLedger)) - 10;
/** Every contract whose events wallets rebuild state from: the confidential tokens, and the private pools with their trees and key registry. */
export const tokenContracts = () => [
  ...ASSETS.map((a) => ({ code: a.code, contract: a.ctoken, from: a.syncFromLedger })),
  ...POOLS.pools.map((p) => ({ code: `pool-${p.asset.kind === "native" ? "XLM" : (p.asset as { code: string }).code}`, contract: p.poolContractId, from: p.deploymentLedger - 2 })),
  { code: "pool-allowlist", contract: POOLS.asp_membership, from: poolFrom },
  { code: "pool-blocklist", contract: POOLS.asp_non_membership, from: poolFrom },
  { code: "pool-registry", contract: POOLS.public_key_registry, from: poolFrom },
];

async function meta(contract: string): Promise<Meta> {
  const s = await getStore().get(key(contract, "meta"));
  return s ? (JSON.parse(s) as Meta) : { cursor: null, pages: 0, count: 0, through: 0, updatedAt: 0 };
}

/** Appends every new event of one token contract. Safe to call often: one run at a time per contract. */
export async function syncContract(contract: string, fromLedger: number): Promise<Meta> {
  const store = getStore();
  if (!(await store.setNX(key(contract, "lock"), "1", 120_000))) return meta(contract);
  try {
    const m = await meta(contract);
    let page: RawEvent[] = m.pages ? (JSON.parse((await store.get(key(contract, `p${m.pages - 1}`))) ?? "[]") as RawEvent[]) : [];
    let pageNo = m.pages ? m.pages - 1 : 0;
    const filters = [{ type: "contract", contractIds: [contract] }];
    let added = 0;
    for (let i = 0; i < 200; i++) {
      const params = m.cursor ? { filters, pagination: { cursor: m.cursor, limit: 100 } } : { filters, startLedger: fromLedger, pagination: { limit: 100 } };
      const res = await rpc<{ events: RawEvent[]; cursor?: string; latestLedger: number }>("getEvents", params);
      for (const ev of res.events) {
        page.push(ev);
        added++;
        if (page.length >= PAGE) {
          await store.set(key(contract, `p${pageNo}`), JSON.stringify(page));
          pageNo++;
          page = [];
        }
      }
      const prev = m.cursor;
      if (res.cursor) m.cursor = res.cursor;
      m.through = res.cursor ? Math.min(cursorLedger(res.cursor), res.latestLedger) : res.latestLedger;
      if (!res.cursor || res.cursor === prev || cursorLedger(res.cursor) >= res.latestLedger) break;
    }
    if (page.length || added) await store.set(key(contract, `p${pageNo}`), JSON.stringify(page));
    m.pages = pageNo + (page.length ? 1 : 0) || m.pages;
    m.count += added;
    m.updatedAt = Date.now();
    await store.set(key(contract, "meta"), JSON.stringify(m));
    return m;
  } finally {
    await store.del(key(contract, "lock"));
  }
}

export async function syncAll() {
  const out: Record<string, Meta> = {};
  for (const t of tokenContracts()) out[t.code] = await syncContract(t.contract, t.from);
  return out;
}

/** Raw events of one contract between two ledgers (inclusive). Tops the archive up first if it is stale. */
export async function readArchive(contract: string, from: number, to: number): Promise<{ events: RawEvent[]; through: number; count: number }> {
  const t = tokenContracts().find((x) => x.contract === contract);
  if (!t) throw new Error("not a contract Hushfold archives");
  let m = await meta(contract);
  if (Date.now() - m.updatedAt > 10 * 60_000 || m.through < to) m = await syncContract(contract, t.from).catch(() => m);
  const store = getStore();
  const events: RawEvent[] = [];
  for (let p = 0; p < m.pages; p++) {
    const page = JSON.parse((await store.get(key(contract, `p${p}`))) ?? "[]") as RawEvent[];
    if (!page.length || page[page.length - 1]!.ledger < from) continue;
    if (page[0]!.ledger > to) break;
    for (const ev of page) if (ev.ledger >= from && ev.ledger <= to) events.push(ev);
  }
  return { events, through: m.through, count: m.count };
}

/** Archive state of one contract (without topping it up). */
export async function archiveMeta(contract: string) {
  return meta(contract);
}
