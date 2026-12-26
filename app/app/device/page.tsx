"use client";

import { useState } from "react";
import { Button, Card, Copy, Note } from "@/components/ui";
import { useWallet } from "@/components/wallet-context";
import { PanelHead } from "@/components/wallet-top";

/**
 * Your wallet on another device. Hushfold keeps no account: every key it uses is derived from a
 * signature by your Stellar wallet, and every balance is rebuilt from the chain. So the same wallet
 * on another device opens the same sealed balances, history and private-pool notes.
 */
export default function DevicePage() {
  const { signer } = useWallet();
  const [ok, setOk] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  if (!signer) return null;
  return (
    <>
      <Card>
        <PanelHead title="Open this wallet on another device" subtitle="Hushfold stores no account. Your keys come from your Stellar wallet's signature and your balances are rebuilt from the chain, so the same wallet anywhere opens the same sealed balances, history and pool notes." />
      </Card>
      {signer.kind === "wallet" ? (
        <Card title={`With ${signer.walletName ?? "your wallet"}`}>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-fog">
            <li>On the other device, add the same account to {signer.walletName ?? "your wallet"} (import its recovery phrase there, in the wallet).</li>
            <li>Open hushfold.vercel.app/app, press Connect a wallet and pick it.</li>
            <li>Approve the key message. Your sealed balances, history and private-pool notes appear: nothing to copy from here.</li>
          </ol>
        </Card>
      ) : (
        <Card title="This test account" subtitle="A test account lives in this browser. To open it elsewhere, use its secret key there, on the connect screen: “Use that test account here”.">
          {!shown ? (
            <>
              <label className="flex items-start gap-2 text-sm text-fog">
                <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1" />
                I understand anyone with this key controls this testnet account.
              </label>
              <div className="mt-3">
                <Button
                  disabled={!ok}
                  onClick={async () => {
                    const { testAccountSecret } = await import("@/lib/signers");
                    setShown(testAccountSecret());
                  }}
                >
                  Show the secret key
                </Button>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <div className="flex items-start gap-2">
                <code aria-label="Test account secret key" className="flex-1 break-all rounded-md bg-night p-2 text-xs">{shown}</code>
                <Copy text={shown} />
              </div>
              <Note>Testnet only. A real account belongs in a wallet like Freighter, never pasted into a website.</Note>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
