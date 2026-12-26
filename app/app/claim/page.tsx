"use client";

import { useEffect, useState } from "react";
import { Button, Card, Field, Note, TxLink } from "@/components/ui";
import { useWallet } from "@/components/wallet-context";
import { DEPLOYMENT } from "@/lib/config";
import { errMsg, fmt, short } from "@/lib/format";
import type { LinkSession, LinkState } from "@/lib/pool";

/** Refuses an address the payout could not reach: no account yet, or (for USDC) no trustline. */
async function checkDestination(to: string, code: string): Promise<void> {
  const r = await fetch(`${DEPLOYMENT.horizonUrl}/accounts/${to}`);
  if (r.status === 404) throw new Error(`${short(to)} doesn't exist on testnet yet. Fund it first (Friendbot gives free test XLM), or move the money into your own private pool instead.`);
  if (!r.ok) return;
  if (code === "XLM") return;
  const a = DEPLOYMENT.assets.find((x) => x.code === code);
  const j = (await r.json()) as { balances: { asset_code?: string; asset_issuer?: string }[] };
  if (a?.issuer && !j.balances.some((b) => b.asset_code === code && b.asset_issuer === a.issuer)) {
    throw new Error(`${short(to)} has no ${code} trustline, so it can't receive ${code}. Add one in its wallet first.`);
  }
}

export default function ClaimPage() {
  const { signer, busy: walletBusy, connect } = useWallet();
  const [text, setText] = useState("");
  const [link, setLink] = useState<{ secret: string; code: "XLM" | "USDC"; amount: bigint } | null>(null);
  const [session, setSession] = useState<LinkSession | null>(null);
  const [state, setState] = useState<LinkState | null>(null);
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ label: string; hash: string } | null>(null);

  useEffect(() => {
    const fromHash = () => {
      const h = location.hash.slice(1);
      if (h.includes("hf-claim:")) {
        history.replaceState(null, "", location.pathname); // the link's secret doesn't stay in the address bar
        setText("");
        void openText(h);
      }
    };
    fromHash();
    window.addEventListener("hashchange", fromHash); // a second link opened while this page is open
    return () => window.removeEventListener("hashchange", fromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (signer && !to) setTo(signer.publicKey);
  }, [signer, to]);

  async function openText(t: string) {
    setErr("");
    setDone(null);
    setState(null);
    setSession(null);
    setLink(null);
    setBusy(true);
    try {
      const lib = await import("@/lib/pool");
      const l = lib.decodeLink(t);
      setLink(l);
      setStatus("Finding the payment in the pool…");
      const s = await lib.openLink(l.secret, l.code, setStatus);
      setSession(s);
      setStatus("Checking it against the pool…");
      let st = await lib.linkState(s);
      for (let i = 0; i < 6 && st.balance === 0n && !st.claimed; i++) {
        await new Promise((r) => setTimeout(r, 4000)); // just sent: give the payment a few ledgers
        st = await lib.linkState(s);
      }
      setState(st);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  async function claim(how: "address" | "pool") {
    if (!session || !link) return;
    setErr("");
    setDone(null);
    setBusy(true);
    try {
      const lib = await import("@/lib/pool");
      let r: { hash: string; amount: bigint };
      if (how === "address") {
        const dest = to.trim();
        await checkDestination(dest, link.code);
        setStatus("Claiming… the proof is made in your browser.");
        r = await lib.claimToAddress(session, dest);
        setDone({ label: `${fmt(r.amount)} ${link.code} sent to ${short(dest)}`, hash: r.hash });
      } else {
        if (!signer) throw new Error("Open your wallet first");
        setStatus("Opening your private pool…");
        const own = await lib.openPool(signer, setStatus);
        setStatus("Moving it into your pool… the proof is made in your browser.");
        r = await lib.claimIntoPool(session, own);
        setDone({ label: `${fmt(r.amount)} ${link.code} moved into your private pool`, hash: r.hash });
      }
      setState(await lib.linkState(session));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  const code = link?.code ?? "XLM";
  const ready = !!state && state.claimable > 0n;

  return (
    <>
      <Card>
        <h1 className="text-xl font-medium text-white">Claim a private payment</h1>
        <p className="mt-1 text-sm text-mist">
          Someone paid you through Hushfold&apos;s private pool and sent you a link. You need no account to claim it: send it to any Stellar address, or into your own private pool. Hushfold&apos;s relay submits the claim and pays its network fee.
        </p>
      </Card>

      {status && <Note>{status}</Note>}
      {err && <Note tone="warn">{err}</Note>}

      {!link && (
        <Card title="Paste the link">
          <div className="space-y-3">
            <Field label="Claim link" value={text} onChange={setText} placeholder="https://hushfold.vercel.app/claim#hf-claim:…" mono />
            <Button disabled={busy || !text.includes("hf-claim:")} onClick={() => void openText(text)}>
              Open it
            </Button>
          </div>
        </Card>
      )}

      {link && (
        <Card title={`${code} waiting for you`} subtitle="Found with the keys in your link and decrypted in this browser. Nothing in the link was sent to a server.">
          {state ? (
            <>
              <div className="flex items-baseline gap-2">
                <span className="num text-3xl font-medium text-white">{fmt(state.balance)}</span>
                <span className="text-fog">{code}</span>
              </div>
              {state.claimed ? (
                <p className="mt-2 text-sm text-fog">This link has been claimed. Each link pays out once.</p>
              ) : state.balance === 0n ? (
                <p className="mt-2 text-sm text-fog">Nothing has arrived for this link yet. If it was just sent, open it again in a minute.</p>
              ) : (
                <p className="mt-2 text-xs text-mist">You receive {fmt(state.claimable)} {code}: the pool takes {fmt(state.fee)} {code} per transaction.</p>
              )}
            </>
          ) : (
            <p className="text-sm text-mist">{busy ? "Opening…" : "Couldn't open it."}</p>
          )}
        </Card>
      )}

      {link && ready && !done && (
        <>
          <Card title="Send it to a Stellar address" subtitle="A withdrawal from the pool: the amount and this address are public. Who paid you is not.">
            <div className="space-y-3">
              <Field label="Stellar address" value={to} onChange={setTo} placeholder="G…" mono />
              <Button disabled={busy || !/^G[A-Z2-7]{55}$/.test(to.trim())} onClick={() => void claim("address")}>
                Claim {fmt(state!.claimable)} {code}
              </Button>
            </div>
          </Card>
          <Card title="Or keep it private" subtitle="Move it into your own private pool balance. The chain shows only that Hushfold's relay sent a pool transaction: not the link, not you, not the amount.">
            {signer ? (
              <Button kind="secondary" disabled={busy} onClick={() => void claim("pool")}>
                Move it into my private pool
              </Button>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button kind="secondary" disabled={walletBusy || busy} onClick={() => void connect("test")}>
                  Use a test account
                </Button>
                <Button kind="secondary" disabled={walletBusy || busy} onClick={() => void connect("wallet")}>
                  Connect a wallet
                </Button>
              </div>
            )}
          </Card>
        </>
      )}

      {done && <Note tone="ok">{done.label}: <TxLink hash={done.hash} /></Note>}
    </>
  );
}
