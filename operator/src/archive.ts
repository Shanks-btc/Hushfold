/**
 * The event archive from the command line: the same "indexer" the web wallet
 * passes to the SDK, reading Hushfold's archive (ARCHIVE_URL, default the live
 * site) for events older than the RPC keeps. See app/lib/archive.ts.
 */
import { rpc } from "@stellar/stellar-sdk";
import { fetchEvents, type ChainClient, type FetchEventsResult, type IndexerClient } from "stellar-confidential-token-sdk";

export const ARCHIVE_URL = process.env.ARCHIVE_URL ?? "https://hushfold.vercel.app/api/archive";

export async function archivedEvents(contractId: string, startLedger = 0, endLedger?: number): Promise<FetchEventsResult> {
  const q = new URLSearchParams({ contract: contractId, from: String(startLedger), ...(endLedger ? { to: String(endLedger) } : {}) });
  const r = await fetch(`${ARCHIVE_URL}?${q}`);
  const j = (await r.json()) as { events?: unknown[]; through?: number; error?: string };
  if (!r.ok || !j.events) throw new Error(`event archive: ${j.error ?? r.status}`);
  if (endLedger && (j.through ?? 0) < endLedger) throw new Error(`event archive only reaches ledger ${j.through}`);
  const parsed = rpc.parseRawEvents({ events: j.events, latestLedger: j.through ?? 0 } as never);
  const fake = { server: { getEvents: async () => ({ events: parsed.events, latestLedger: j.through ?? 0, cursor: undefined }) }, cfg: { contracts: { token: contractId } } };
  return fetchEvents(fake as unknown as ChainClient, { startLedger, contractId });
}

export const archive = {
  cfg: { baseUrl: ARCHIVE_URL },
  health: async () => ({ latestSyncedLedger: 0 }),
  fetchEvents: (o: { contractId: string; startLedger?: number; endLedger?: number }) => archivedEvents(o.contractId, o.startLedger ?? 0, o.endLedger),
  resolveEventRef: async (contractId: string, ref: { ledger: number; id: string; txHash: string }) =>
    (await archivedEvents(contractId, ref.ledger, ref.ledger)).events.find((e) => e.cursor === ref.id && e.txHash === ref.txHash) ?? null,
} as unknown as IndexerClient;
