import { settle } from "@/lib/server/pool";
import { body, options, run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const OPTIONS = options;

/** Recognise the payment (from txHash if given) and pay the business out. Safe to call by anyone, any number of times. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return run(async () => {
    const b = await body(req);
    return settle(id, b.txHash ? String(b.txHash) : undefined);
  });
}
