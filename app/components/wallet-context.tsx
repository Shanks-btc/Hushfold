"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ASSETS, assetByCode, type Asset } from "@/lib/config";
import { withSponsor } from "@/lib/sponsor";
import { connectFreighter, existingTestAccount, forgetTestAccount, testAccount, type AppSigner } from "@/lib/signers";
import { errMsg } from "@/lib/format";
import type { PrivateWallet, WalletView } from "@/lib/wallet";

interface Ctx {
  /** The account, once connected. */
  signer: AppSigner | null;
  /** The selected asset (USDC, EURC, XLM). */
  asset: Asset;
  setAsset: (code: string) => void;
  /** The hidden-balance wallet for the selected asset. */
  wallet: PrivateWallet | null;
  view: WalletView | null;
  status: string;
  error: string;
  busy: boolean;
  connect: (how: "freighter" | "test") => Promise<void>;
  disconnect: () => void;
  refresh: () => Promise<void>;
  /** Runs an action with busy/status/error handling, then refreshes. */
  run: (label: string, fn: (w: PrivateWallet) => Promise<unknown>) => Promise<boolean>;
  setStatus: (s: string) => void;
  /** Show decrypted amounts (true) or the seal (false). Remembered in this browser. */
  reveal: boolean;
  setReveal: (r: boolean) => void;
}

const WalletCtx = createContext<Ctx | null>(null);
const LAST = "pi:last-signer";
const ASSET_KEY = "pi:asset";

export function WalletProvider({ children }: { children: ReactNode }) {
  const [signer, setSigner] = useState<AppSigner | null>(null);
  const [asset, setAssetState] = useState<Asset>(ASSETS[0]!);
  const [wallet, setWallet] = useState<PrivateWallet | null>(null);
  const [view, setView] = useState<WalletView | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reveal, setRevealState] = useState(false);
  useEffect(() => {
    try {
      setRevealState(localStorage.getItem("pi:reveal") === "1");
    } catch {
      /* storage unavailable */
    }
  }, []);
  const setReveal = useCallback((r: boolean) => {
    setRevealState(r);
    try {
      localStorage.setItem("pi:reveal", r ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }, []);
  const wallets = useRef(new Map<string, PrivateWallet>());
  const current = useRef<PrivateWallet | null>(null);

  const refresh = useCallback(async () => {
    const w = current.current;
    if (!w) return;
    try {
      const v = await w.refresh();
      if (current.current === w) setView(v);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  /** Opens (or reuses) the wallet for `a` and makes it current. */
  const open = useCallback(async (s: AppSigner, a: Asset) => {
    let w = wallets.current.get(a.code);
    if (!w) {
      const { PrivateWallet } = await import("@/lib/wallet");
      w = await PrivateWallet.connect(s, a, setStatus);
      wallets.current.set(a.code, w);
    }
    current.current = w;
    setWallet(w);
    setView(null);
    setStatus("Loading balances…");
    const v = await w.refresh();
    if (current.current === w) setView(v);
    setStatus("");
  }, []);

  const attach = useCallback(
    async (raw: AppSigner) => {
      const s = withSponsor(raw);
      setSigner(s);
      localStorage.setItem(LAST, s.kind);
      const a = assetByCode(localStorage.getItem(ASSET_KEY));
      setAssetState(a);
      await open(s, a);
    },
    [open],
  );

  const connect = useCallback(
    async (how: "freighter" | "test") => {
      setError("");
      setBusy(true);
      try {
        await attach(how === "freighter" ? await connectFreighter() : await testAccount(setStatus));
      } catch (e) {
        setError(errMsg(e));
        setStatus("");
      } finally {
        setBusy(false);
      }
    },
    [attach],
  );

  // Asset choice survives reloads; a test account reconnects silently (Freighter needs a click).
  useEffect(() => {
    setAssetState(assetByCode(localStorage.getItem(ASSET_KEY)));
    if (localStorage.getItem(LAST) === "test") {
      const s = existingTestAccount();
      if (s) attach(s).catch((e) => setError(errMsg(e)));
    }
  }, [attach]);

  const setAsset = useCallback(
    (code: string) => {
      const a = assetByCode(code);
      localStorage.setItem(ASSET_KEY, a.code);
      setAssetState(a);
      if (!signer) return;
      setError("");
      setBusy(true);
      open(signer, a)
        .catch((e) => {
          setError(errMsg(e));
          setStatus("");
        })
        .finally(() => setBusy(false));
    },
    [signer, open],
  );

  const disconnect = useCallback(() => {
    for (const w of wallets.current.values()) void w.destroy();
    wallets.current.clear();
    current.current = null;
    setSigner(null);
    setWallet(null);
    setView(null);
    localStorage.removeItem(LAST);
  }, []);

  const run = useCallback(
    async (label: string, fn: (w: PrivateWallet) => Promise<unknown>) => {
      const w = current.current;
      if (!w) return false;
      setError("");
      setBusy(true);
      setStatus(label);
      try {
        await fn(w);
        setStatus("");
        await refresh();
        return true;
      } catch (e) {
        setError(errMsg(e));
        setStatus("");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  return (
    <WalletCtx.Provider value={{ signer, asset, setAsset, wallet, view, status, error, busy, connect, disconnect, refresh, run, setStatus, reveal, setReveal }}>
      {children}
    </WalletCtx.Provider>
  );
}

export function useWallet(): Ctx {
  const c = useContext(WalletCtx);
  if (!c) throw new Error("useWallet outside WalletProvider");
  return c;
}

export { forgetTestAccount };
