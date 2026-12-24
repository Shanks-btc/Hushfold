import { sponsor, sponsorAddress, MAX_INNER_FEE, PER_ACCOUNT_PER_DAY } from "@/lib/server/sponsor";
import { body, options, run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = options;
/** Is fee sponsorship on, and with which account and limits. */
export const GET = () => run(async () => ({ sponsor: sponsorAddress(), maxInnerFee: MAX_INNER_FEE, perAccountPerDay: PER_ACCOUNT_PER_DAY }));
/** { xdr: signed inner transaction } -> { xdr: fee bump paid by the sponsor } */
export const POST = (req: Request) => run(async () => sponsor(await body(req, 200_000)));
