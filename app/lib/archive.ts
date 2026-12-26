/**
 * Client side of the event archive: an "indexer" the SDK's hybrid event source
 * calls for ledgers older than the RPC still keeps. Raw events from
 * /api/archive go through the stellar-sdk RPC parser and then the SDK's own
 * fetchEvents decoder, the same path as live RPC events, so the decoded events
 * are identical. The SDK then checks the rebuilt balance against the chain.
 */
import { rpc } from "@stellar/stellar-sdk";
import { fetchEvents, resolveEventRef, type ChainClient, type EventRef, type FetchEventsResult, type IndexerClient } from "stellar-confidential-token-sdk";
import { POOL_SERVICE_URL } from "@/lib/config";

export async function archivedEvents(contractId: string, startLedger = 0, endLedger?: number): Promise<FetchEventsResult> {
  const q = new URLSearchParams({ contract: contractId, from: String(startLedger), ...(endLedger ? { to: String(endLedger) } : {}) });
  const r = await fetch(`${POOL_SERVICE_URL}/archive?${q}`);
  const j = (await r.json()) as { events?: unknown[]; through?: number; error?: string };
  if (!r.ok || !j.events) throw new Error(`event archive: ${j.error ?? r.status}`);
  if (endLedger && (j.through ?? 0) < endLedger) throw new Error(`event archive only reaches ledger ${j.through}`);
  const parsed = rpc.parseRawEvents({ events: j.events, latestLedger: j.through ?? 0 } as never);
  const fake = { server: { getEvents: async () => ({ events: parsed.events, latestLedger: j.through ?? 0, cursor: undefined }) }, cfg: { contracts: { token: contractId } } };
  return fetchEvents(fake as unknown as ChainClient, { startLedger: startLedger, contractId });
}

/** Pass as the `indexer` of StateEngine / hybridFetchEvents. */
export const archive = {
  cfg: { baseUrl: `${POOL_SERVICE_URL}/archive` },
  health: async () => ({ latestSyncedLedger: 0 }),
  fetchEvents: (o: { contractId: string; startLedger?: number; endLedger?: number }) => archivedEvents(o.contractId, o.startLedger ?? 0, o.endLedger),
  resolveEventRef: async (contractId: string, ref: { ledger: number; id: string; txHash: string }) =>
    (await archivedEvents(contractId, ref.ledger, ref.ledger)).events.find((e) => e.cursor === ref.id && e.txHash === ref.txHash) ?? null,
} as unknown as IndexerClient;

/**
 * For checking receipts: resolve the payment from the RPC when it still has it,
 * and from the archive only for payments older than the RPC keeps.
 */
export function receiptIndexer(client: ChainClient): IndexerClient {
  return {
    ...(archive as unknown as object),
    resolveEventRef: async (contractId: string, ref: EventRef) =>
      (await resolveEventRef(client, ref).catch(() => null)) ??
      (await archivedEvents(contractId, ref.ledger, ref.ledger)).events.find((e) => e.cursor === ref.id && e.txHash === ref.txHash) ??
      null,
  } as unknown as IndexerClient;
}
