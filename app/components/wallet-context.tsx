"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { connectFreighter, existingTestAccount, forgetTestAccount, testAccount, type AppSigner } from "@/lib/signers";
import { errMsg } from "@/lib/format";
import type { PrivateWallet, WalletView } from "@/lib/wallet";

interface Ctx {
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
}

const WalletCtx = createContext<Ctx | null>(null);
const LAST = "pi:last-signer";

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<PrivateWallet | null>(null);
  const [view, setView] = useState<WalletView | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const walletRef = useRef<PrivateWallet | null>(null);

  const refresh = useCallback(async () => {
    const w = walletRef.current;
    if (!w) return;
    try {
      setView(await w.refresh());
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  const attach = useCallback(
    async (signer: AppSigner) => {
      const { PrivateWallet } = await import("@/lib/wallet");
      const w = await PrivateWallet.connect(signer, setStatus);
      walletRef.current = w;
      setWallet(w);
      localStorage.setItem(LAST, signer.kind);
      setStatus("Loading balances…");
      setView(await w.refresh());
      setStatus("");
    },
    [],
  );

  const connect = useCallback(
    async (how: "freighter" | "test") => {
      setError("");
      setBusy(true);
      try {
        const signer = how === "freighter" ? await connectFreighter() : await testAccount(setStatus);
        await attach(signer);
      } catch (e) {
        setError(errMsg(e));
        setStatus("");
      } finally {
        setBusy(false);
      }
    },
    [attach],
  );

  // Reconnect a test account silently on reload (Freighter needs a click).
  useEffect(() => {
    if (localStorage.getItem(LAST) === "test") {
      const s = existingTestAccount();
      if (s) attach(s).catch((e) => setError(errMsg(e)));
    }
  }, [attach]);

  const disconnect = useCallback(() => {
    void walletRef.current?.destroy();
    walletRef.current = null;
    setWallet(null);
    setView(null);
    localStorage.removeItem(LAST);
  }, []);

  const run = useCallback(
    async (label: string, fn: (w: PrivateWallet) => Promise<unknown>) => {
      const w = walletRef.current;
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
    <WalletCtx.Provider value={{ wallet, view, status, error, busy, connect, disconnect, refresh, run, setStatus }}>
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
