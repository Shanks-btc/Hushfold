/**
 * Stellar wallets through Stellar Wallets Kit (Creit Tech, MIT).
 *
 * Hushfold derives your confidential and pool keys from a SEP-53 message
 * signature, so it offers only the wallets the kit can ask to sign a message:
 * Freighter (now Varial), xBull, LOBSTR and Hana. Albedo and Rabet sign
 * transactions but not messages, so the keys can't be made with them.
 *
 * Every message signature a wallet returns is checked against the SEP-53
 * payload and the wallet's address before it is used: a wallet that signs
 * something else is refused rather than silently giving wrong keys.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { sep53Payload } from "stellar-confidential-token-sdk";
import { DEPLOYMENT } from "./config";
import { errMsg } from "./format";
import type { AppSigner } from "./signers";

export interface WalletOption {
  id: string;
  name: string;
  icon: string;
  url: string;
  available: boolean;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
let kitP: Promise<any> | null = null;

async function kit(): Promise<any> {
  if (!kitP) {
    kitP = (async () => {
      const [{ StellarWalletsKit }, { VarialModule }, { xBullModule }, { LobstrModule }, { HanaModule }] = await Promise.all([
        import("@creit.tech/stellar-wallets-kit/sdk"),
        import("@creit.tech/stellar-wallets-kit/modules/varial"),
        import("@creit.tech/stellar-wallets-kit/modules/xbull"),
        import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
        import("@creit.tech/stellar-wallets-kit/modules/hana"),
      ]);
      StellarWalletsKit.init({ modules: [new VarialModule(), new xBullModule(), new LobstrModule(), new HanaModule()], network: DEPLOYMENT.networkPassphrase as any });
      return StellarWalletsKit;
    })();
    kitP.catch(() => (kitP = null));
  }
  return kitP;
}

const NAMES: Record<string, string> = { varial: "Freighter (Varial)" };

/** The wallets Hushfold can use, and whether each is installed in this browser. */
export async function walletOptions(): Promise<WalletOption[]> {
  const k = await kit();
  const list = (await k.refreshSupportedWallets()) as { id: string; name: string; icon: string; url: string; isAvailable: boolean }[];
  return list.map((w) => ({ id: w.id, name: NAMES[w.id] ?? w.name, icon: w.icon, url: w.url, available: w.isAvailable }));
}

/** Turns whatever a wallet returned for signMessage into the raw 64-byte signature, checked against the SEP-53 payload. */
function sep53Signature(returned: unknown, message: Uint8Array, address: string, wallet: string): Uint8Array {
  const payload = Buffer.from(sep53Payload(message));
  const kp = Keypair.fromPublicKey(address);
  const candidates: Uint8Array[] = [];
  const push = (u: Uint8Array | null) => u && u.length === 64 && candidates.push(u);
  if (typeof returned === "string") {
    const s = returned.trim();
    if (/^[0-9a-f]{128}$/i.test(s)) push(Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16))));
    try {
      push(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
    } catch {
      /* not base64 */
    }
  } else if (returned instanceof Uint8Array) push(new Uint8Array(returned));
  else if (Array.isArray((returned as { data?: number[] })?.data)) push(Uint8Array.from((returned as { data: number[] }).data));
  for (const c of candidates) if (kp.verify(payload, Buffer.from(c))) return c;
  throw new Error(`${wallet} signed the message in a way Hushfold can't check (not SEP-53), so your keys can't be made with it. Use Freighter, xBull, LOBSTR or Hana, or a test account.`);
}

/** Connects the chosen wallet and returns a signer for it. */
export async function connectWallet(id: string): Promise<AppSigner> {
  const k = await kit();
  const options = await walletOptions();
  const opt = options.find((o) => o.id === id);
  if (!opt) throw new Error("Hushfold can't use that wallet");
  if (!opt.available) throw new Error(`${opt.name} isn't installed in this browser. Get it from ${opt.url}, or use a test account.`);
  k.setWallet(id);
  let address: string;
  try {
    address = (await k.fetchAddress()).address;
  } catch (e) {
    throw new Error(`${opt.name} didn't share an account: ${errMsg(e)}`);
  }
  if (!/^G[A-Z2-7]{55}$/.test(address ?? "")) throw new Error(`${opt.name} didn't share an account`);
  const opts = { networkPassphrase: DEPLOYMENT.networkPassphrase, address };
  return {
    kind: "wallet",
    walletName: opt.name,
    publicKey: address,
    async sign(xdr: string) {
      try {
        const r = await k.signTransaction(xdr, opts);
        return r.signedTxXdr as string;
      } catch (e) {
        throw new Error(`${opt.name}: ${errMsg(e)}`);
      }
    },
    async signMessage(message: Uint8Array) {
      let r: { signedMessage?: unknown; signerAddress?: string };
      try {
        r = await k.signMessage(new TextDecoder().decode(message), opts);
      } catch (e) {
        throw new Error(`${opt.name}: ${errMsg(e)}`);
      }
      if (r.signerAddress && r.signerAddress !== address) throw new Error(`${opt.name} signed with ${r.signerAddress}, expected ${address}`);
      return sep53Signature(r.signedMessage, message, address, opt.name);
    },
  };
}

export async function disconnectWallet(): Promise<void> {
  if (!kitP) return;
  try {
    await (await kit()).disconnect();
  } catch {
    /* nothing connected */
  }
}
