import { openAccount } from "@/lib/server/sponsor";
import { body, options, run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = options;
/** { address } -> { xdr: account creation with the reserve sponsored, signed by the sponsor } */
export const POST = (req: Request) => run(async () => openAccount(await body(req)));
