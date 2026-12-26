/**
 * The view key, checked on testnet against real accounts (npm run viewkey):
 *   1. the viewing key alone rebuilds the same balances as the full key set, and passes the SDK's on-chain check
 *   2. it reads the amount of every transfer the account sent, the same as the full key
 *   3. it matches the account's public viewing key on chain; a different key doesn't
 *   4. it cannot spend: a transfer proof made without the spending secret is refused by the prover
 * Writes docs/viewkey.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import {
  CircuitProver, DOMAIN, H, MemoryStore, StateEngine, buildTransferWitness, decryptWithDomain, disclosureNonce, ecdh, hybridFetchEvents, scalarMul, senderEphemeralScalar,
  type ConfidentialEvent, type KeyPair,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { archive } from "./archive.js";
import { assetOf, chainClient, confidentialKeys, loadDeployment } from "./lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const d = loadDeployment();
const a = assetOf(d, "XLM");
const client = chainClient(d, a);
const results: { check: string; ok: boolean; detail: string }[] = [];
const check = (c: string, ok: boolean, detail = "") => { results.push({ check: c, ok, detail }); console.log(`${ok ? "ok  " : "FAIL"}  ${c}${detail ? `  (${detail})` : ""}`); };

const secrets = ["alice", "bob"].map((n) => (JSON.parse(fs.readFileSync(path.join(root, "operator/data/wallets", `${n}.json`), "utf8")) as { secret: string }).secret);
secrets.push(...Object.values(JSON.parse(fs.readFileSync(path.join(root, "operator/data/bench-accounts.json"), "utf8")) as Record<string, string>));
const { events } = await hybridFetchEvents(client, archive, { fromLedger: a.syncFromLedger });
let spendTried = false;
for (const s of secrets) {
  const kp = Keypair.fromSecret(s);
  const rec = await client.confidentialBalance(kp.publicKey());
  if (!rec) continue;
  const who = `${kp.publicKey().slice(0, 6)}…`;
  const full = confidentialKeys(kp, a.ctoken);
  const view: KeyPair = { sk: 0n, vk: full.vk, Y: rec.spendingKey, PVK: rec.viewingPublicKey, addrF: full.addrF };
  const sync = (keys: KeyPair) => new StateEngine({ client, store: new MemoryStore(), keys, address: kp.publicKey(), fromLedger: a.syncFromLedger, indexer: archive }).sync();
  const [f, v] = await Promise.all([sync(full), sync(view)]);
  check(`${who}: the view key alone rebuilds the balance and it passes the on-chain check`, f.spendable.v === v.spendable.v && f.receiving.v === v.receiving.v, `${Number(v.spendable.v + v.receiving.v) / 1e7} XLM`);
  const sent = (events as ConfidentialEvent[]).filter((e): e is Extract<ConfidentialEvent, { type: "transfer" }> => e.type === "transfer" && e.from === kp.publicKey());
  let same = 0;
  for (const ev of sent) {
    const amt = async (k: KeyPair) => {
      const sigma = disclosureNonce(ev);
      const rE = senderEphemeralScalar(k, { rE: ev.rE, sigma });
      const to = await client.confidentialBalance(ev.to);
      return rE === null || !to ? null : decryptWithDomain(ev.vTilde, DOMAIN.TRANSFER_AMOUNT, ecdh(rE, to.viewingPublicKey), sigma);
    };
    const [x, y] = await Promise.all([amt(full), amt(view)]);
    if (x !== null && x === y) same++;
  }
  if (sent.length) check(`${who}: the view key reads the amount of every transfer it sent`, same === sent.length, `${same} of ${sent.length}`);
  check(`${who}: the view key matches the public viewing key on chain; a different key doesn't`, scalarMul(full.vk, H).equals(rec.viewingPublicKey) && !scalarMul(full.vk + 1n, H).equals(rec.viewingPublicKey));
  if (!spendTried && v.spendable.v > 0n) {
    spendTried = true;
    const kAud = await client.auditorKey(rec.auditorId);
    const w = buildTransferWitness({ keys: view, v: v.spendable.v, r: v.spendable.r, amount: 1n, pvkB: rec.viewingPublicKey, kAudR: kAud, kAudS: kAud });
    const prover = new CircuitProver(loadCircuit("transfer"));
    let err = "";
    try { await prover.prove(w.inputs); } catch (e) { err = String((e as Error).message).slice(0, 80); }
    await prover.destroy();
    check(`${who}: spending with the view key alone is refused: no transfer proof can be made`, err !== "", err || "a proof was produced");
  }
}
const passed = results.filter((r) => r.ok).length;
fs.writeFileSync(path.join(root, "docs", "viewkey.json"), JSON.stringify({ ranAt: new Date().toISOString(), asset: a.code, passed, failed: results.length - passed, results }, null, 2));
console.log(`\n${passed} passed, ${results.length - passed} failed`);
process.exit(passed === results.length ? 0 : 1);
