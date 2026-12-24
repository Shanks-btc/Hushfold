/**
 * Hushfold pays the network fee for its own contract calls.
 *
 * withSponsor() wraps a signer: after the user signs, the signed transaction
 * goes to the fee sponsor (/api/sponsor), which wraps it in a fee bump it pays
 * for. If the sponsor is not set up or refuses (another kind of transaction,
 * a daily limit), the user's own signed transaction is sent and the user pays
 * the fee as before. The sponsor never sees a key and cannot change the
 * transaction: a fee bump only adds who pays.
 */
import type { AppSigner } from "./signers";
import { POOL_SERVICE_URL } from "./config";

export interface SponsorInfo {
  sponsor: string | null;
}

let info: Promise<SponsorInfo> | null = null;
export function sponsorInfo(): Promise<SponsorInfo> {
  info ??= fetch(`${POOL_SERVICE_URL}/sponsor`)
    .then((r) => (r.ok ? (r.json() as Promise<SponsorInfo>) : { sponsor: null }))
    .catch(() => ({ sponsor: null }));
  return info;
}

/** The last transaction's fee: paid by the sponsor, or by the user and why. */
export const lastFee: { sponsored: boolean; reason?: string } = { sponsored: false };

export function withSponsor(signer: AppSigner): AppSigner {
  return {
    ...signer,
    async sign(xdr: string) {
      const signed = await signer.sign(xdr);
      try {
        const r = await fetch(`${POOL_SERVICE_URL}/sponsor`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ xdr: signed }),
        });
        const j = (await r.json()) as { xdr?: string; error?: string };
        if (r.ok && j.xdr) {
          lastFee.sponsored = true;
          lastFee.reason = undefined;
          return j.xdr;
        }
        lastFee.sponsored = false;
        lastFee.reason = j.error ?? `sponsor answered ${r.status}`;
      } catch (e) {
        lastFee.sponsored = false;
        lastFee.reason = e instanceof Error ? e.message : String(e);
      }
      return signed;
    },
  };
}
