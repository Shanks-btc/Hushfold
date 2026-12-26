import { relay, relayAddress, RELAY_MAX_FEE, RELAY_PER_IP_PER_DAY } from "@/lib/server/relay";
import { body, options, run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = options;
/** Is the pool relay on, and with which account. */
export const GET = () => run(async () => ({ relay: relayAddress(), maxFee: RELAY_MAX_FEE, perNetworkPerDay: RELAY_PER_IP_PER_DAY }));
/** { xdr: a pool transfer or withdrawal with the relay as source and sender } -> { xdr: signed by the relay } */
export const POST = (req: Request) =>
  run(async () => relay(await body(req, 200_000), (req.headers.get("x-forwarded-for") ?? "local").split(",")[0]!.trim()));
