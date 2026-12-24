import { NextResponse } from "next/server";
import { HttpError } from "./pool";

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET,POST,OPTIONS",
};

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: cors });
}

export function options() {
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function body(req: Request, max = 10_000): Promise<Record<string, unknown>> {
  const raw = await req.text();
  if (raw.length > max) throw new HttpError(413, "body too large");
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new HttpError(400, "body must be JSON");
  }
}

/** Runs a handler and turns errors into JSON, like the earlier service. */
export async function run(f: () => Promise<unknown>, okStatus = 200) {
  try {
    return json(await f(), okStatus);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error("[pool]", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
