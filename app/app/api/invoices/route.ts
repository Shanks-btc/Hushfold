import { createInvoice, listInvoices } from "@/lib/server/pool";
import { body, options, run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = options;

/** A business's invoices, signed with its wallet (SEP-53) within 10 minutes. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  return run(() => listInvoices(u.searchParams.get("business") ?? "", Number(u.searchParams.get("ts")), u.searchParams.get("sig") ?? ""));
}

export async function POST(req: Request) {
  return run(async () => createInvoice(await body(req)), 201);
}
