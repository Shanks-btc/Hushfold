"use client";

import { useCallback, useEffect, useState } from "react";
import { AddrLink, Button, Card, Copy, Field, Note, Tabs, TxLink } from "@/components/ui";
import { QR } from "@/components/qr";
import { useWallet } from "@/components/wallet-context";
import { PanelHead } from "@/components/wallet-top";
import { DEPLOYMENT } from "@/lib/config";
import { errMsg, fmt, parseUsdc, short } from "@/lib/format";
import type { ClaimLink, PoolSession, PoolView } from "@/lib/pool";

interface Done {
  label: string;
  hash: string;
  check?: { source: string; senderIn: boolean; recipientIn: boolean; amountIn: boolean };
  link?: string;
}

type LinkStatus = "waiting" | "claimed" | "arriving" | "checking";

/** What a relayed transaction gives away: its source, and whether either address or the amount appears anywhere in it. */
async function inspect(hash: string, sender: string, recipient: string, amount: bigint): Promise<Done["check"]> {
  const { Keypair } = await import("@stellar/stellar-sdk");
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`${DEPLOYMENT.horizonUrl}/transactions/${hash}`);
    if (r.ok) {
      const t = (await r.json()) as { source_account: string; envelope_xdr: string; result_xdr: string };
      const bytes = new Uint8Array([...atob(t.envelope_xdr)].map((c) => c.charCodeAt(0)));
      const has = (needle: Uint8Array) => {
        outer: for (let k = 0; k + needle.length <= bytes.length; k++) {
          for (let j = 0; j < needle.length; j++) if (bytes[k + j] !== needle[j]) continue outer;
          return true;
        }
        return false;
      };
      const key = (a: string) => new Uint8Array(Keypair.fromPublicKey(a).rawPublicKey());
      const amt = new Uint8Array(8);
      new DataView(amt.buffer).setBigUint64(0, amount);
      return { source: t.source_account, senderIn: has(key(sender)), recipientIn: has(key(recipient)), amountIn: has(amt) };
    }
    await new Promise((x) => setTimeout(x, 1500));
  }
  return undefined;
}

export default function PoolPage() {
  const { signer, asset, setAsset } = useWallet();
  const [session, setSession] = useState<PoolSession | null>(null);
  const [view, setView] = useState<PoolView | null>(null);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"in" | "send" | "out">("in");
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [mode, setMode] = useState<"address" | "link">("address");
  const [links, setLinks] = useState<(ClaimLink & { status: LinkStatus })[]>([]);
  const [proving, setProving] = useState<string | null>(null);
  const [dName, setDName] = useState("");
  const [dMsg, setDMsg] = useState("");
  const [dAmts, setDAmts] = useState("1, 5, 20");
  const [dUrl, setDUrl] = useState("");
  const [fundsReq, setFundsReq] = useState("");
  const [reqText, setReqText] = useState("");
  const [proofOut, setProofOut] = useState<{ note: string; text: string } | null>(null);
  const code = asset.code;
  const supported = code === "XLM" || code === "USDC";

  const refresh = useCallback(async (s: PoolSession) => {
    const lib = await import("@/lib/pool");
    setView(await lib.poolView(s, code));
    const mine = lib.savedLinks(s.address).filter((l) => l.code === code);
    setLinks(mine.map((l) => ({ ...l, status: "checking" as LinkStatus })));
    const out: (ClaimLink & { status: LinkStatus })[] = [];
    for (const l of mine) {
      try {
        const st = await lib.linkState(await lib.openLink(l.secret, l.code));
        out.push({ ...l, status: st.claimed ? "claimed" : st.balance > 0n ? "waiting" : "arriving" });
      } catch {
        out.push({ ...l, status: "arriving" });
      }
    }
    setLinks(out);
  }, [code]);

  useEffect(() => {
    if (!signer || !supported) return;
    let live = true;
    setErr("");
    setView(null);
    (async () => {
      try {
        const { openPool } = await import("@/lib/pool");
        const s = await openPool(signer, (m) => live && setStatus(m));
        if (!live) return;
        setSession(s);
        setStatus("");
        await refresh(s);
      } catch (e) {
        if (live) setErr(errMsg(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [signer, supported, refresh]);

  async function act(label: string, f: (s: PoolSession, lib: typeof import("@/lib/pool")) => Promise<Done | null>) {
    if (!session) return;
    setErr("");
    setDone(null);
    setBusy(true);
    setStatus(`${label}… the proof is made in your browser.`);
    try {
      const lib = await import("@/lib/pool");
      const d = await f(session, lib);
      if (d) setDone(d);
      setAmount("");
      await refresh(session);
      setTimeout(() => void refresh(session).catch(() => {}), 6000); // the change note lands a ledger or two later
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  let parsed: bigint | null = null;
  try {
    parsed = amount.trim() ? parseUsdc(amount) : null;
  } catch {
    parsed = null;
  }
  if (!signer) return null;

  return (
    <>
      <Card>
        <PanelHead
          title="Private pool"
          subtitle="Hides who you pay, not just how much. Money in the pool moves with zero-knowledge proofs (Groth16), made in your browser and checked on chain. Hushfold's relay sends it, so your address isn't in the transaction."
        />
      </Card>

      {!supported ? (
        <Note>
          There is a private pool for XLM and USDC.{" "}
          <button type="button" className="link-u text-signal" onClick={() => setAsset("XLM")}>
            Switch to XLM
          </button>
          .
        </Note>
      ) : (
        <>
          {status && <Note>{status}</Note>}
          {err && <Note tone="warn">{err}</Note>}

          <Card title={`${code} in the pool`} subtitle="Your notes, found on chain with your pool keys and decrypted in this browser.">
            {view ? (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="num text-3xl font-medium text-white">{fmt(view.balance)}</span>
                  <span className="text-fog">{code}</span>
                </div>
                {view.pending > 0n && <p className="mt-1 text-xs text-mist">+{fmt(view.pending)} {code} arriving, being checked against the pool.</p>}
                <p className="mt-2 text-xs text-mist">Pool fee: {fmt(view.fee)} {code} per transaction, taken from what moves. Hushfold pays the network fee for sends and withdrawals.</p>
                {!view.registered && (
                  <div className="mt-3 rounded-xl border border-line p-3 text-sm">
                    <p className="text-fog">So people can pay you privately by your Stellar address, register your pool keys once. It makes a proof that you hold them; your wallet pays the small network fee.</p>
                    <div className="mt-2">
                      <Button kind="secondary" disabled={busy} onClick={() => void act("Registering your pool keys", async (s, lib) => {
                        const h = await lib.registerKeys(s);
                        return h ? { label: "Pool keys registered", hash: h } : null;
                      })}>
                        Register my pool keys
                      </Button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-mist">{err ? "Couldn't open the pool." : "Opening…"}</p>
            )}
          </Card>

          <Card>
            <Tabs
              value={tab}
              onChange={(v) => { setTab(v); setDone(null); }}
              options={[
                { value: "in", label: "Move in" },
                { value: "send", label: "Send privately" },
                { value: "out", label: "Withdraw" },
              ]}
            />
            <div className="mt-4 space-y-3">
              {tab === "in" && (
                <>
                  <p className="text-sm text-mist">From your public {code}. This step is public, like any deposit: your account and the amount show. What you do inside the pool afterwards doesn&apos;t.</p>
                  <Field label={`Amount (${code})`} value={amount} onChange={setAmount} placeholder="5.00" />
                  <Button disabled={busy || !view || parsed === null} onClick={() => void act("Moving it into the pool", async (s, lib) => ({ label: `${fmt(parsed!)} ${code} moved into the pool`, hash: await lib.deposit(s, code, parsed!) }))}>
                    Move {parsed !== null ? `${fmt(parsed)} ${code}` : ""} in
                  </Button>
                </>
              )}
              {tab === "send" && (
                <>
                  <div className="flex gap-2 text-sm" role="radiogroup" aria-label="Send to">
                    {([["address", "To a Stellar address"], ["link", "As a link"]] as const).map(([v, l]) => (
                      <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => { setMode(v); setDone(null); }} className={`press rounded-full border px-3 py-1 ${mode === v ? "border-signal text-white" : "border-line text-mist hover:text-white"}`}>
                        {l}
                      </button>
                    ))}
                  </div>
                  {mode === "link" ? (
                    <>
                      <p className="text-sm text-mist">For anyone, even with no Stellar account. The money goes privately to fresh keys inside a link; whoever opens it claims it to any address or into their own pool. The chain shows only that Hushfold&apos;s relay sent a pool transaction. Send the link privately: anyone who has it can claim it.</p>
                      <Field label={`Amount (${code})`} value={amount} onChange={setAmount} placeholder="2.00" />
                      <Button
                        disabled={busy || !view || parsed === null}
                        onClick={() => void act("Sending it into a link", async (s, lib) => {
                          const r = await lib.createLink(s, code, parsed!);
                          return { label: `${fmt(parsed!)} ${code} sent privately into a link`, hash: r.hash, link: r.url, check: await inspect(r.hash, s.address, r.address, parsed!) };
                        })}
                      >
                        Make a {parsed !== null ? `${fmt(parsed)} ${code} ` : ""}link
                      </Button>
                    </>
                  ) : (
                  <>
                  <p className="text-sm text-mist">To anyone who opened Hushfold&apos;s pool once. The chain shows only that Hushfold&apos;s relay sent a pool transaction: not you, not them, not the amount.</p>
                  <Field label="Their Stellar address" value={to} onChange={setTo} placeholder="G…" mono />
                  <Field label={`Amount (${code})`} value={amount} onChange={setAmount} placeholder="2.00" />
                  <Button
                    disabled={busy || !view || parsed === null || !/^G[A-Z2-7]{55}$/.test(to.trim())}
                    onClick={() => void act("Sending privately", async (s, lib) => {
                      const dest = to.trim();
                      if (!(await lib.canReceive(s, dest))) throw new Error("That account hasn't registered pool keys yet. Ask them to open Hushfold's pool once, or pay them from your sealed balance.");
                      const hash = await lib.send(s, code, dest, parsed!);
                      return { label: `${fmt(parsed!)} ${code} sent privately to ${short(dest)}`, hash, check: await inspect(hash, s.address, dest, parsed!) };
                    })}
                  >
                    Send {parsed !== null ? `${fmt(parsed)} ${code}` : ""} privately
                  </Button>
                  </>
                  )}
                </>
              )}
              {tab === "out" && (
                <>
                  <p className="text-sm text-mist">Out to a public balance. The amount and the receiving address are public, as any withdrawal&apos;s are; the relay sends it, and what&apos;s left in the pool stays private.</p>
                  <Field label="To (leave empty for your own account)" value={to} onChange={setTo} placeholder={signer.publicKey} mono />
                  <Field label={`Amount (${code})`} value={amount} onChange={setAmount} placeholder="1.00" />
                  <Button
                    disabled={busy || !view || parsed === null || (to.trim() !== "" && !/^G[A-Z2-7]{55}$/.test(to.trim()))}
                    onClick={() => void act("Withdrawing", async (s, lib) => ({ label: `${fmt(parsed!)} ${code} withdrawn`, hash: await lib.withdraw(s, code, parsed!, to.trim() || undefined) }))}
                  >
                    Withdraw {parsed !== null ? `${fmt(parsed)} ${code}` : ""}
                  </Button>
                </>
              )}
              {done && (
                <div className="space-y-2">
                  <Note tone="ok">{done.label}: <TxLink hash={done.hash} /></Note>
                  {done.link && (
                    <div className="rounded-xl border border-signal/60 p-3">
                      <p className="text-sm text-white">The link</p>
                      <p className="mt-1 break-all font-mono text-xs text-fog">{done.link}</p>
                      <div className="mt-2 flex items-end justify-between gap-3">
                        <Copy text={done.link} label="Copy link" />
                        <QR text={done.link} label="QR code for the claim link" size={150} />
                      </div>
                      <p className="mt-2 text-xs text-mist">Anyone with it can claim the money once, so send it privately. Until it&apos;s claimed you can take it back below.</p>
                    </div>
                  )}
                  {done.check && (
                    <Note tone={done.check.senderIn || done.check.recipientIn || done.check.amountIn ? "warn" : "ok"}>
                      Checked on chain: the transaction&apos;s source is {done.check.source === session?.relay ? "Hushfold's relay" : <AddrLink address={done.check.source} />}. Your address is {done.check.senderIn ? "in it" : "not in it"}, theirs is {done.check.recipientIn ? "in it" : "not in it"}, and the amount is {done.check.amountIn ? "in it" : "not in it"}.
                    </Note>
                  )}
                </div>
              )}
            </div>
          </Card>

          {links.length > 0 && (
            <Card title="Your links" subtitle="Links you made in this browser. Taking one back moves its money into your own pool, privately.">
              <ul className="rows divide-y divide-line text-sm">
                {links.map((l) => (
                  <li key={l.secret} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-fog">
                      <span className="num font-mono text-white">{fmt(BigInt(l.amount))} {code}</span>{" "}
                      <span className="text-xs text-mist">{new Date(l.at).toLocaleString()}</span>
                      <span className="block text-xs">{l.status === "claimed" ? "Claimed" : l.status === "waiting" ? "Waiting to be claimed" : l.status === "arriving" ? "Arriving" : "Checking…"}</span>
                    </span>
                    {l.status === "waiting" && (
                      <span className="flex gap-2">
                        <Copy text={(typeof window !== "undefined" ? location.origin : "") + "/claim#" + encodeLinkSafe(l)} label="Copy" />
                        <Button kind="secondary" disabled={busy} onClick={() => void act("Taking the link back", async (s, lib) => {
                          const r = await lib.claimIntoPool(await lib.openLink(l.secret, l.code), s);
                          return { label: `${fmt(r.amount)} ${code} taken back into your pool`, hash: r.hash };
                        })}>
                          Take back
                        </Button>
                      </span>
                    )}
                    {l.status === "claimed" && (
                      <button type="button" className="link-u text-xs text-mist hover:text-white" onClick={() => void import("@/lib/pool").then((lib) => { lib.forgetLink(signer.publicKey, l.secret); setLinks((x) => x.filter((y) => y.secret !== l.secret)); })}>
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {view && (
            <Card title="Prove funds" subtitle="Prove you hold at least an amount in the pool, without showing how much, which notes, or your address. Hushfold's own zero-knowledge circuit proves it in this browser; Hushfold's contract verifies it on chain.">
              <div className="space-y-3">
                <p className="text-xs text-mist">Ask the person for a request (they make one at hushfold.vercel.app/funds) and paste it here.</p>
                <textarea value={fundsReq} onChange={(e) => setFundsReq(e.target.value)} rows={2} aria-label="Their proof-of-funds request" placeholder="hf-fundsreq:…" className="w-full rounded-md border border-line bg-night p-2 font-mono text-xs outline-none focus:border-signal" />
                <Button disabled={busy || !fundsReq.includes("hf-fundsreq:")} onClick={() => void act("Proving funds", async (s, lib) => {
                  const req = lib.decodeFundsRequest(fundsReq);
                  if (req.code !== code) throw new Error(`That request is for ${req.code}: switch to ${req.code} at the top`);
                  const r = await lib.proveFunds(s, req, setStatus);
                  return { label: `Proved at least ${fmt(BigInt(req.min))} ${req.code} to ${req.label}, verified on chain in ${(r.ms / 1000).toFixed(1)} s of proving`, hash: r.hash };
                })}>
                  Prove it
                </Button>
              </div>
            </Card>
          )}

          {view && (
            <Card title="Your donation page" subtitle="A page anyone can donate to through the pool. Donors' gifts reach you as notes here, and the chain doesn't show who gave to you.">
              {!view.registered ? (
                <p className="text-sm text-fog">Register your pool keys first (above), so donations can reach your address.</p>
              ) : (
                <div className="space-y-3">
                  <Field label="Name shown to donors" value={dName} onChange={setDName} placeholder="Ada's open-source fund" />
                  <Field label="A short message" value={dMsg} onChange={setDMsg} placeholder="Thanks for keeping this project going." />
                  <Field label={`Suggested amounts (${code}, comma separated)`} value={dAmts} onChange={setDAmts} placeholder="1, 5, 20" />
                  <Button kind="secondary" onClick={() => void import("@/lib/pool").then((lib) => setDUrl(lib.donationUrl({ to: signer.publicKey, code: code as "XLM" | "USDC", name: dName.trim(), message: dMsg.trim(), amounts: dAmts.split(",").map((a) => a.trim()).filter(Boolean) })))}>
                    Make my donation link
                  </Button>
                  {dUrl && (
                    <div className="rounded-xl border border-signal/60 p-3">
                      <p className="break-all font-mono text-xs text-fog">{dUrl}</p>
                      <div className="mt-2 flex items-end justify-between gap-3">
                        <Copy text={dUrl} label="Copy link" />
                        <QR text={dUrl} label="QR code for your donation page" size={150} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}

          {view && view.notes.some((n) => n.amount > 0n) && (
            <Card title={`Notes (${view.notes.filter((n) => n.amount > 0n).length})`} subtitle="Each note is an encrypted amount in the pool that only your keys open. Spending one publishes only its nullifier, which can't be linked back to it. Prove an unspent note to one person with a receipt.">
              <ul className="rows divide-y divide-line text-sm">
                {view.notes.filter((n) => n.amount > 0n).map((n) => (
                  <li key={n.id} className="py-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-fog">{n.spent ? "Spent" : n.pending ? "Arriving" : "Unspent"} <span className="text-xs text-mist">ledger {n.ledger}</span></span>
                      <span className="flex items-center gap-3">
                        <span className={`num font-mono ${n.spent ? "text-mist line-through" : "text-white"}`}>{fmt(n.amount)} {code}</span>
                        {!n.spent && !n.pending && (
                          <button type="button" className="link-u text-xs text-signal" onClick={() => { setProving(proving === n.id ? null : n.id); setProofOut(null); setReqText(""); }}>
                            {proving === n.id ? "Close" : "Prove"}
                          </button>
                        )}
                      </span>
                    </div>
                    {proving === n.id && (
                      <div className="mt-2 space-y-2 rounded-xl border border-line p-3">
                        <p className="text-xs text-mist">Ask the person for a request code (they make one at hushfold.vercel.app/verify). Your receipt proves you own this note and its amount, for them only; your other notes, your address and who paid you stay private.</p>
                        <textarea value={reqText} onChange={(e) => setReqText(e.target.value)} rows={2} aria-label="Their request code" placeholder="hf-poolreq:…" className="w-full rounded-md border border-line bg-night p-2 font-mono text-xs outline-none focus:border-signal" />
                        <Button disabled={busy || !reqText.includes("hf-poolreq:")} onClick={() => void act("Making a receipt", async (s, lib) => {
                          const req = lib.decodePoolRequest(reqText);
                          setProofOut({ note: n.id, text: await lib.proveNote(s, code, n.id, req) });
                          return null;
                        })}>
                          Make receipt
                        </Button>
                        {proofOut?.note === n.id && (
                          <div className="flex items-start gap-2">
                            <code className="max-h-24 flex-1 overflow-hidden break-all rounded-md bg-night p-2 text-[10px]">{proofOut.text}</code>
                            <Copy text={proofOut.text} label="Copy receipt" />
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </>
  );
}

/** The claim-link text for a saved link (same encoding as lib/pool's encodeLink, kept here so the list renders without loading the SDK). */
function encodeLinkSafe(l: ClaimLink): string {
  const j = JSON.stringify({ v: 1, s: l.secret, c: l.code, n: l.amount });
  return "hf-claim:" + btoa(j).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
