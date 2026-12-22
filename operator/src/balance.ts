/**
 * Decrypts an account's confidential USDC balance from on-chain events.
 *
 *   SECRET=S... npx tsx src/balance.ts
 *
 * Only the account's own keys (or its auditor's) can read these numbers; on
 * chain they are Pedersen commitments.
 */
import { MemoryStore, StateEngine } from "stellar-confidential-token-sdk";
import { chainClient, confidentialKeys, loadDeployment, secretFromEnv, usdc } from "./lib.js";

const d = loadDeployment();
const kp = secretFromEnv("SECRET");
const client = chainClient(d);
const engine = new StateEngine({
  client,
  store: new MemoryStore(),
  keys: confidentialKeys(kp, d.ctoken),
  address: kp.publicKey(),
  fromLedger: d.deployedAtLedger,
});
const s = await engine.sync();
console.log(`${kp.publicKey()}`);
console.log(`  receiving ${usdc(s.receiving.v)} USDC, spendable ${usdc(s.spendable.v)} USDC (checked against on-chain commitments)`);
