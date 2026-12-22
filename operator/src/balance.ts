/**
 * Decrypts an account's confidential USDC balance from on-chain events.
 *
 *   SECRET=S... npx tsx src/balance.ts        (every asset of the deployment)
 *
 * Only the account's own keys (or its auditor's) can read these numbers; on
 * chain they are Pedersen commitments.
 */
import { MemoryStore, StateEngine } from "stellar-confidential-token-sdk";
import { amount, chainClient, confidentialKeys, loadDeployment, secretFromEnv } from "./lib.js";

const d = loadDeployment();
const kp = secretFromEnv("SECRET");
console.log(kp.publicKey());
for (const a of d.assets) {
  const client = chainClient(d, a);
  if (!(await client.confidentialBalance(kp.publicKey()))) {
    console.log(`  ${a.code}: not registered`);
    continue;
  }
  const engine = new StateEngine({
    client,
    store: new MemoryStore(),
    keys: confidentialKeys(kp, a.ctoken),
    address: kp.publicKey(),
    fromLedger: a.syncFromLedger,
  });
  const s = await engine.sync();
  console.log(`  ${a.code}: receiving ${amount(s.receiving.v)}, spendable ${amount(s.spendable.v)} (checked against on-chain commitments)`);
}
