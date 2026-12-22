/** USDC on Stellar has 7 decimals. */
export const UNIT = 10_000_000n;

export function fmt(units: bigint): string {
  const neg = units < 0n;
  const u = neg ? -units : units;
  const whole = u / UNIT;
  const frac = (u % UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}${frac ? "." + frac : ""}`;
}

/** Parses "12.5" into 125000000 units; throws on anything else. */
export function parseUsdc(s: string): bigint {
  const t = s.trim();
  if (!/^\d+(\.\d{1,7})?$/.test(t)) throw new Error("Enter an amount like 12.50 (up to 7 decimals)");
  const [w, f = ""] = t.split(".");
  const v = BigInt(w!) * UNIT + BigInt(f.padEnd(7, "0"));
  if (v <= 0n) throw new Error("Amount must be more than zero");
  return v;
}

export function short(addr: string, n = 4): string {
  return addr.length > 2 * n + 1 ? `${addr.slice(0, n)}…${addr.slice(-n)}` : addr;
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}
