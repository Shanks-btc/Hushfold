/**
 * Attacks on the view key and the event archive (part of `npm run attack`'s results):
 *   - spend from an account with only its view key
 *   - read one account with another account's view key
 *   - feed a wallet a doctored archive: one payment's amount changed, one payment left out
 * Writes bench/results/attacks-<time>.json, merged into the README by scripts/readme-blocks.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { CircuitProver, DOMAIN, H, MemoryStore, StateEngine, buildTransferWitness, decryptWithDomain, disclosureNonce, ecdh, hybridFetchEvents, scalarMul, senderEphemeralScalar, type ChainClient, type ConfidentialEvent, type IndexerClient, type KeyPair } from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { archive } from "./archive.js";
import { assetOf, chainClient, confidentialKeys, loadDeployment } from "./lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const d = loadDeployment();
const a = assetOf(d, "XLM");
const real = chainClient(d, a);
interface Result { attack: string; how: string; refused: boolean; evidence: string; tx?: string }
const results: Result[] = [];
const record = (r: Result) => { results.push(r); console.log(`${r.refused ? "REFUSED" : "NOT REFUSED"}  ${r.attack}\n          ${r.evidence}`); };

const load = (n: string) => Keypair.fromSecret((JSON.parse(fs.readFileSync(path.join(root, "operator/data/wallets", `${n}.json`), "utf8")) as { secret: string }).secret);
const bench = Object.values(JSON.parse(fs.readFileSync(path.join(root, "operator/data/bench-accounts.json"), "utf8")) as Record<string, string>).map((s) => Keypair.fromSecret(s));
const victim = bench[0]!; // an account with many payments
const other = load("alice");
const vRec = (await real.confidentialBalance(victim.publicKey()))!;
const oRec = (await real.confidentialBalance(other.publicKey()))!;
const full = confidentialKeys(victim, a.ctoken);
const viewKeys: KeyPair = { sk: 0n, vk: full.vk, Y: vRec.spendingKey, PVK: vRec.viewingPublicKey, addrF: full.addrF };
const engine = (client: ChainClient, keys: KeyPair, indexer?: IndexerClient) => new StateEngine({ client, store: new MemoryStore(), keys, address: victim.publicKey(), fromLedger: a.syncFromLedger, indexer });

// 1. Spend with the view key alone.
{
  const st = await engine(real, viewKeys, archive).sync();
  const kAud = await real.auditorKey(vRec.auditorId);
  const w = buildTransferWitness({ keys: viewKeys, v: st.spendable.v, r: st.spendable.r, amount: 1n, pvkB: oRec.viewingPublicKey, kAudR: kAud, kAudS: kAud });
  const prover = new CircuitProver(loadCircuit("transfer"));
  let err = "";
  try { await prover.prove(w.inputs); } catch (e) { err = String((e as Error).message).slice(0, 60); }
  await prover.destroy();
  record({ attack: "Spend from an account with only its view key", how: "build a private send of the account's real balance from its view key, with no spending secret", refused: err !== "", evidence: err ? `no transfer proof can be made: ${err}` : "a proof was produced" });
}
// 2. Another account's view key.
{
  const matches = scalarMul(full.vk, H).equals(oRec.viewingPublicKey);
  record({ attack: "Read one account with another account's view key", how: "present the victim's view key relabelled as another account, as the View page receives it", refused: !matches, evidence: matches ? "the key matched" : "refused: the key's public half is not the viewing key that account registered on chain" });
}
// 3 and 4. A doctored archive, with the RPC keeping only the last ~3 hours.
const latest = (await real.server.getLatestLedger()).sequence;
const short = Object.create(real) as ChainClient;
const server = Object.create(real.server);
server.getHealth = async () => ({ status: "healthy", oldestLedger: latest - 2000, latestLedger: latest, ledgerRetentionWindow: 2000 });
Object.defineProperty(short, "server", { value: server });
const doctored = (f: (evs: ConfidentialEvent[]) => ConfidentialEvent[]) =>
  ({ ...(archive as object), fetchEvents: async (o: { contractId: string; startLedger?: number; endLedger?: number }) => { const r = await archive.fetchEvents(o as never); return { ...r, events: f(r.events) }; } }) as unknown as IndexerClient;
const mine = (e: ConfidentialEvent) => (e.type === "transfer" && e.to === victim.publicKey()) || (e.type === "deposit" && e.to === victim.publicKey());
/** Money in minus money out, from the events, decrypted: what the wallet's and the View page's "adds up" line computes. null if an amount can't be read. */
async function historyTotal(client: ChainClient, indexer: IndexerClient, eng: StateEngine): Promise<bigint | null> {
  const { events } = await hybridFetchEvents(client, indexer, { fromLedger: a.syncFromLedger });
  const me = victim.publicKey();
  let t = 0n;
  for (const ev of events) {
    let v: bigint | null = null;
    try {
      if (ev.type === "transfer" && ev.to === me) v = eng.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer;
      else if (ev.type === "transfer" && ev.from === me) {
        const sigma = disclosureNonce(ev);
        const rE = senderEphemeralScalar(full, { rE: ev.rE, sigma });
        const to = await real.confidentialBalance(ev.to);
        v = rE === null || !to ? null : -decryptWithDomain(ev.vTilde, DOMAIN.TRANSFER_AMOUNT, ecdh(rE, to.viewingPublicKey), sigma);
      } else if (ev.type === "deposit" && ev.to === me) v = ev.amount;
      else if (ev.type === "withdraw" && ev.from === me) v = -ev.amount;
      else continue;
    } catch { v = null; }
    if (v === null || v >= 1n << 127n || v <= -(1n << 127n)) return null;
    t += v;
  }
  return t;
}
const truth = await engine(real, full).sync();
const balance = truth.spendable.v + truth.receiving.v;
{
  const honest = await historyTotal(short, archive, engine(short, full, archive));
  record({ attack: "Control: the honest archive's history adds up to the balance", how: "", refused: honest === balance, evidence: `${honest} = ${balance}` });
}
for (const [name, how, f] of [
  ["Feed a wallet a doctored event archive: change one payment's amount", "serve the archive with one of the account's private payments changed", (evs: ConfidentialEvent[]) => { const i = evs.findIndex((e) => e.type === "transfer" && (e.to === victim.publicKey() || e.from === victim.publicKey())); if (i >= 0) evs[i] = { ...(evs[i] as Extract<ConfidentialEvent, { type: "transfer" }>), vTilde: ((evs[i] as Extract<ConfidentialEvent, { type: "transfer" }>).vTilde + 1n) }; return evs; }],
  ["Feed a wallet a doctored event archive: leave one payment out", "serve the archive without one of the account's payments in", (evs: ConfidentialEvent[]) => { const i = evs.findIndex(mine); if (i >= 0) evs.splice(i, 1); return evs; }],
] as const) {
  const bad = doctored(f as never);
  const eng = engine(short, full, bad);
  let st;
  let err = "";
  try { st = await eng.sync(); } catch (e) { err = (e as Error).constructor.name; }
  const sameBalance = !!st && st.spendable.v + st.receiving.v === balance;
  const t = await historyTotal(short, bad, eng);
  const flagged = t !== balance;
  record({
    attack: name,
    how,
    refused: (err !== "" || sameBalance) && flagged,
    evidence: `${err ? `the SDK refused the state (${err})` : sameBalance ? "the balance is unchanged (later events re-encrypt the whole balance, checked against the chain)" : "the BALANCE changed"}; the history is flagged: it adds up to ${t === null ? "an unreadable amount" : t} instead of ${balance}`,
  });
}
results.shift(); // the control isn't an attack
const ranAt = new Date().toISOString();
const out = path.join(root, "bench", "results", `attacks-${ranAt.replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(out, JSON.stringify({ ranAt, network: d.network, victim: victim.publicKey(), results }, null, 1));
console.log(`\n${results.filter((r) => r.refused).length} of ${results.length} attacks refused. Wrote ${path.relative(root, out)}`);
