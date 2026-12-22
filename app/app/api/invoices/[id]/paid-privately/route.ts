import { payPrivately } from "@/lib/server/pool";
import { body, options, run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const OPTIONS = options;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return run(async () => payPrivately(id, await body(req)));
}
