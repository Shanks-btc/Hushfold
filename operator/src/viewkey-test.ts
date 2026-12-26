/**
 * Hands-on check of the protocol's viewing key before building on it:
 *   1. the viewing key alone reconstructs the same balances as the full key set
 *   2. it matches the account's public viewing key on chain (so a view key can be checked)
 *   3. it cannot spend: a transfer proof built without the spending key fails
 */
import fs from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { CircuitProver, H, MemoryStore, StateEngine, buildTransferWitness, scalarMul, type KeyPair } from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { assetOf, chainClient, confidentialKeys, loadDeployment } from "./lib.js";

const d = loadDeployment();
const a = assetOf(d, "XLM");
const client = chainClient(d, a);
const cands = ["alice", "bob"].map((n) => (JSON.parse(fs.readFileSync(`data/wallets/${n}.json`, "utf8")) as { secret: string }).secret);
const b = JSON.parse(fs.readFileSync("data/bench-accounts.json", "utf8")) as Record<string, string>;
cands.push(...Object.values(b));
for (const s of cands) {
  const kp = Keypair.fromSecret(s);
  const rec = await client.confidentialBalance(kp.publicKey());
  if (!rec) continue;
  const full = confidentialKeys(kp, a.ctoken);
  const viewOnly: KeyPair = { sk: 0n, vk: full.vk, Y: rec.spendingKey, PVK: rec.viewingPublicKey, addrF: full.addrF };
  const sync = (keys: KeyPair) => new StateEngine({ client, store: new MemoryStore(), keys, address: kp.publicKey(), fromLedger: a.syncFromLedger }).sync();
  const [f, v] = await Promise.all([sync(full), sync(viewOnly)]);
  console.log(kp.publicKey().slice(0, 6), "full:", f.spendable.v, f.receiving.v, "| view key:", v.spendable.v, v.receiving.v, "| same:", f.spendable.v === v.spendable.v && f.receiving.v === v.receiving.v);
  console.log("  vk·H equals the on-chain public viewing key:", scalarMul(full.vk, H).equals(rec.viewingPublicKey), "| a random key:", scalarMul(full.vk + 1n, H).equals(rec.viewingPublicKey));
  if (f.spendable.v > 0n) {
    const kAud = await client.auditorKey(rec.auditorId);
    const w = buildTransferWitness({ keys: viewOnly, v: v.spendable.v, r: v.spendable.r, amount: 1n, pvkB: rec.viewingPublicKey, kAudR: kAud, kAudS: kAud });
    const prover = new CircuitProver(loadCircuit("transfer"));
    try {
      await prover.prove(w.inputs);
      console.log("  !! a transfer proof was produced with the view key alone");
    } catch (e) {
      console.log("  spend with the view key alone: proof refused ->", String((e as Error).message).slice(0, 120));
    }
    await prover.destroy();
    break;
  }
}
