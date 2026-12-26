import { sweep } from "@/lib/server/pool";
import { syncAll } from "@/lib/server/archive";
import { json, run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Daily backstop (vercel.json). Vercel sends CRON_SECRET as a bearer token when it is set. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);
  return run(async () => ({ sweep: await sweep(), archive: await syncAll() }));
}
