import deployment from "./deployment.json";

export interface Deployment {
  network: string;
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  deployedAtLedger: number;
  inbox: string;
  usdc: string;
  usdcIssuer: string;
  ctoken: string;
  verifier: string;
  auditorRegistry: string;
  defaultAuditorId: number;
  pool: string;
  feeBps: number;
  cctp: { forwarder: string; transmitter: string; stellarDomain: number };
}

export const DEPLOYMENT = deployment as Deployment;

/** The operator's pool service (invoices). */
export const POOL_SERVICE_URL = process.env.NEXT_PUBLIC_POOL_SERVICE_URL ?? "http://localhost:8787";

export const EXPLORER = `https://stellar.expert/explorer/${DEPLOYMENT.network}`;
