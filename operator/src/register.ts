/**
 * Registers an account with the confidential USDC token, so payments to it
 * land in its confidential balance.
 *
 *   SECRET=S... [AUDITOR_ID=1] npx tsx src/register.ts
 *
 * The register proof is generated locally; the secret key never leaves this
 * machine and is read from the environment, not the command line.
 */
import { CircuitProver, buildRegisterWitness, submitRegister } from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { chainClient, confidentialKeys, loadDeployment, secretFromEnv, signerFor } from "./lib.js";

const d = loadDeployment();
const kp = secretFromEnv("SECRET");
const auditorId = Number(process.env.AUDITOR_ID ?? d.defaultAuditorId);
const client = chainClient(d);

if (await client.confidentialBalance(kp.publicKey())) {
  console.log(`${kp.publicKey()} is already registered`);
  process.exit(0);
}
const keys = confidentialKeys(kp, d.ctoken);
const w = buildRegisterWitness(keys, kp.publicKey());
const prover = new CircuitProver(loadCircuit("register"));
const t0 = Date.now();
const { proof } = await prover.prove(w.inputs);
const r = await submitRegister(client, signerFor(kp, d), kp.publicKey(), auditorId, w, proof);
await prover.destroy();
console.log(`registered ${kp.publicKey()} with auditor ${auditorId} (proof ${Date.now() - t0} ms), tx ${r.hash}`);
