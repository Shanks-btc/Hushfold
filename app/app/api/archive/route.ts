import { readArchive, syncAll, tokenContracts } from "@/lib/server/archive";
import { options, run } from "@/lib/server/http";
import { HttpError } from "@/lib/server/pool";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const OPTIONS = options;

/**
 * GET /api/archive                         -> how far the archive reaches, per token
 * GET /api/archive?contract=C…&from=&to=   -> raw RPC events of one token between two ledgers
 */
export async function GET(req: Request) {
  return run(async () => {
    const u = new URL(req.url);
    const contract = u.searchParams.get("contract");
    if (!contract) {
      const m = await syncAll();
      return { tokens: tokenContracts().map((t) => ({ ...t, ...m[t.code] })) };
    }
    const from = Number(u.searchParams.get("from") ?? 0);
    const to = Number(u.searchParams.get("to") ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < from) throw new HttpError(400, "bad ledger range");
    return readArchive(contract, from, to);
  });
}
