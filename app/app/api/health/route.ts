import { health } from "@/lib/server/pool";
import { run } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const GET = () => run(async () => health());
