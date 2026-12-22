import deployment from "./deployment.json";

export interface Asset {
  code: string;
  issuer: string | null;
  sac: string;
  ctoken: string;
  inbox: string;
  deployedAtLedger: number;
  syncFromLedger: number;
  feeBps: number;
  decimals: number;
  /** Only USDC can arrive from other chains (Circle CCTP). */
  crossChain: boolean;
}

export interface Deployment {
  network: string;
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  verifier: string;
  auditorRegistry: string;
  defaultAuditorId: number;
  pool: string;
  cctp: { forwarder: string; transmitter: string; stellarDomain: number };
  assets: Asset[];
}

export const DEPLOYMENT = deployment as Deployment;
export const ASSETS = DEPLOYMENT.assets;
export const assetByCode = (code: string | null | undefined): Asset =>
  ASSETS.find((a) => a.code === (code ?? "").toUpperCase()) ?? ASSETS[0]!;

/** The operator's pool service (invoices, auditor keys). */
/** The invoice service: this app's own API routes unless pointed elsewhere. */
export const POOL_SERVICE_URL = process.env.NEXT_PUBLIC_POOL_SERVICE_URL ?? "/api";

export const EXPLORER = `https://stellar.expert/explorer/${DEPLOYMENT.network}`;
