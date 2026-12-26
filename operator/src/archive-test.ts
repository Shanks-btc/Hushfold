/**
 * Checks the event archive: (1) archived events decode byte-for-byte like the
 * RPC's; (2) with the RPC pretending to keep only the last ~3 hours, wallets
 * rebuild the same balances from the archive and pass the SDK's on-chain check;
 * (3) without the archive, the same wallets fail that check.
 */
import fs from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { MemoryStore, StateEngine, eventToJson, fetchEvents, type ChainClient } from "stellar-confidential-token-sdk";
import { archive, archivedEvents } from "./archive.js";
import { assetOf, chainClient, confidentialKeys, loadDeployment } from "./lib.js";

const d = loadDeployment();
let ok = true;
const results: { check: string; ok: boolean; detail: string }[] = [];
const check = (label: string, pass: boolean, extra = "") => { ok &&= pass; results.push({ check: label, ok: pass, detail: extra }); console.log(`${pass ? "ok  " : "FAIL"}  ${label}${extra ? `  (${extra})` : ""}`); };
const ser = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v));

for (const code of ["XLM", "USDC"]) {
  const a = assetOf(d, code);
  const client = chainClient(d, a);
  const live = await fetchEvents(client, { startLedger: a.syncFromLedger, contractId: a.ctoken });
  const arch = await archivedEvents(a.ctoken, a.syncFromLedger, live.latestLedger - 30);
  const liveUpTo = live.events.filter((e) => e.ledger <= live.latestLedger - 30);
  check(`${code}: ${arch.events.length} archived events decode identically to the RPC's`, arch.events.length === liveUpTo.length && ser(arch.events.map(eventToJson)) === ser(liveUpTo.map(eventToJson)));
}

// Pretend the RPC only keeps the last 2,000 ledgers (~3 hours).
const a = assetOf(d, "XLM");
const real = chainClient(d, a);
const latest = (await real.server.getLatestLedger()).sequence;
const short = Object.create(real) as ChainClient;
const server = Object.create(real.server);
server.getHealth = async () => ({ status: "healthy", oldestLedger: latest - 2000, latestLedger: latest, ledgerRetentionWindow: 2000 });
Object.defineProperty(short, "server", { value: server });

const secrets = ["alice", "bob"].map((n) => (JSON.parse(fs.readFileSync(`data/wallets/${n}.json`, "utf8")) as { secret: string }).secret);
secrets.push(...Object.values(JSON.parse(fs.readFileSync("data/bench-accounts.json", "utf8")) as Record<string, string>));
for (const s of secrets) {
  const kp = Keypair.fromSecret(s);
  const rec = await real.confidentialBalance(kp.publicKey());
  if (!rec) continue;
  const keys = confidentialKeys(kp, a.ctoken);
  const mk = (client: ChainClient, indexer?: typeof archive) => new StateEngine({ client, store: new MemoryStore(), keys, address: kp.publicKey(), fromLedger: a.syncFromLedger, indexer });
  const truth = await mk(real).sync();
  const fromArchive = await mk(short, archive).sync();
  check(`${kp.publicKey().slice(0, 6)}: with only 3 h of RPC history, the archive rebuilds the balance and it matches the chain`, fromArchive.spendable.v === truth.spendable.v && fromArchive.receiving.v === truth.receiving.v, `${truth.spendable.v}`);
  let err = "";
  try { await mk(short).sync(); } catch (e) { err = (e as Error).constructor.name; }
  check(`${kp.publicKey().slice(0, 6)}: without the archive, the same wallet fails the on-chain check`, err !== "", err || "no error");
}
fs.writeFileSync(new URL("../../docs/archive-check.json", import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), archive: process.env.ARCHIVE_URL ?? "https://hushfold.vercel.app/api/archive", passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results }, null, 2));
process.exit(ok ? 0 : 1);
