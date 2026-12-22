/**
 * Storage for the invoice service. On Vercel: a Redis-compatible store over
 * its REST API (Upstash, connected from the Vercel dashboard, which sets
 * KV_REST_API_URL and KV_REST_API_TOKEN). Locally: one JSON file, so the same
 * code runs with no setup. Only the handful of operations the service needs.
 */
import fs from "node:fs";
import path from "node:path";

export interface Store {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** Sets only if absent. With ttlMs, the key expires. Returns true if it set it. */
  setNX(key: string, value: string, ttlMs?: number): Promise<boolean>;
  del(key: string): Promise<void>;
  sadd(set: string, member: string): Promise<void>;
  srem(set: string, member: string): Promise<void>;
  smembers(set: string): Promise<string[]>;
  /** Increments a counter that expires ttlSec after it was created. */
  incr(key: string, ttlSec: number): Promise<number>;
  kind: "redis" | "file";
}

class RedisRest implements Store {
  kind = "redis" as const;
  constructor(
    private url: string,
    private token: string,
  ) {}
  private async cmd(...args: (string | number)[]): Promise<unknown> {
    const r = await fetch(this.url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    const j = (await r.json()) as { result?: unknown; error?: string };
    if (!r.ok || j.error) throw new Error(`store: ${j.error ?? r.status}`);
    return j.result;
  }
  async get(k: string) {
    return ((await this.cmd("GET", k)) as string | null) ?? null;
  }
  async set(k: string, v: string) {
    await this.cmd("SET", k, v);
  }
  async setNX(k: string, v: string, ttlMs?: number) {
    return (await this.cmd(...(["SET", k, v, "NX"] as (string | number)[]).concat(ttlMs ? ["PX", ttlMs] : []))) === "OK";
  }
  async del(k: string) {
    await this.cmd("DEL", k);
  }
  async sadd(s: string, m: string) {
    await this.cmd("SADD", s, m);
  }
  async srem(s: string, m: string) {
    await this.cmd("SREM", s, m);
  }
  async smembers(s: string) {
    return (await this.cmd("SMEMBERS", s)) as string[];
  }
  async incr(k: string, ttlSec: number) {
    const n = (await this.cmd("INCR", k)) as number;
    if (n === 1) await this.cmd("EXPIRE", k, ttlSec);
    return n;
  }
}

/** Local development only: one process, one file. */
class FileStore implements Store {
  kind = "file" as const;
  private data: { kv: Record<string, { v: string; exp?: number }>; sets: Record<string, string[]> };
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { kv: {}, sets: {} };
  }
  private flush() {
    fs.writeFileSync(this.file, JSON.stringify(this.data), { mode: 0o600 });
  }
  private live(k: string) {
    const e = this.data.kv[k];
    if (e && e.exp && e.exp < Date.now()) delete this.data.kv[k];
    return this.data.kv[k];
  }
  async get(k: string) {
    return this.live(k)?.v ?? null;
  }
  async set(k: string, v: string) {
    this.data.kv[k] = { v };
    this.flush();
  }
  async setNX(k: string, v: string, ttlMs?: number) {
    if (this.live(k)) return false;
    this.data.kv[k] = { v, exp: ttlMs ? Date.now() + ttlMs : undefined };
    this.flush();
    return true;
  }
  async del(k: string) {
    delete this.data.kv[k];
    this.flush();
  }
  async sadd(s: string, m: string) {
    const set = (this.data.sets[s] ??= []);
    if (!set.includes(m)) set.push(m);
    this.flush();
  }
  async srem(s: string, m: string) {
    this.data.sets[s] = (this.data.sets[s] ?? []).filter((x) => x !== m);
    this.flush();
  }
  async smembers(s: string) {
    return [...(this.data.sets[s] ?? [])];
  }
  async incr(k: string, ttlSec: number) {
    const e = this.live(k);
    const n = (e ? Number(e.v) : 0) + 1;
    this.data.kv[k] = { v: String(n), exp: e?.exp ?? Date.now() + ttlSec * 1000 };
    this.flush();
    return n;
  }
}

let store: Store | undefined;
export function getStore(): Store {
  if (store) return store;
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) store = new RedisRest(url, token);
  else if (process.env.VERCEL) throw new Error("no store connected: add a Redis store (Upstash) to this Vercel project");
  else store = new FileStore(path.join(process.cwd(), ".data", "pool.json"));
  return store;
}
