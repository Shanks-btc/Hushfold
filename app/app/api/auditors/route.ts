import { registerAuditor } from "@/lib/server/pool";
import { body, options, run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const OPTIONS = options;

export async function POST(req: Request) {
  return run(async () => registerAuditor(await body(req)), 201);
}
