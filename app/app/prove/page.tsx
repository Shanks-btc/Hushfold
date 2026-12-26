"use client";

import { useEffect, useRef, useState } from "react";
import {
  DisclosureVerifyError,
  fromHex,
  generateRecipientKeys,
  newDisclosureRequest,
  proverFromArtifact,
  recipientKeysFromSecret,
  toHex32,
  verifyDisclosure,
  type CircuitProver,
  type DisclosableEvent,
  type DisclosureBundle,
  type DisclosureRequest,
  type RecipientKeys,
  type VerifiedDisclosure,
} from "stellar-confidential-token-sdk";
import discloseRecipientCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_recipient.json";
import discloseRecipientVk from "stellar-confidential-token-sdk/circuits/disclosure/disclose_recipient.vk.json";
import discloseSenderCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_sender.json";
import discloseSenderVk from "stellar-confidential-token-sdk/circuits/disclosure/disclose_sender.vk.json";
import { AddrLink, Button, Card, Copy, Note, Tabs, TxLink } from "@/components/ui";
import { useWallet } from "@/components/wallet-context";
import { PanelHead } from "@/components/wallet-top";
import { ensureBrowserBackend } from "@/lib/bb-loader";
import { ASSETS } from "@/lib/config";
import { errMsg, fmt, short } from "@/lib/format";

// Receipt codes are JSON, base64url-encoded, with a readable prefix.
const enc = (prefix: string, o: unknown) => prefix + btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function dec<T>(prefix: string, code: string): T {
  const t = code.trim();
  if (!t.startsWith(prefix)) throw new Error(`That is not a ${prefix.replace(":", "")} code`);
  const b = t.slice(prefix.length).replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(b + "=".repeat((4 - (b.length % 4)) % 4))) as T;
}
const REQ = "pi-request:";
const RECEIPT = "pi-receipt:";
const KEYS = "pi:receipt-verifier-key";
const ARTIFACTS = {
  disclose_recipient: { circuit: discloseRecipientCircuit, vk: discloseRecipientVk as { vkBase64: string } },
  disclose_sender: { circuit: discloseSenderCircuit, vk: discloseSenderVk as { vkBase64: string } },
} as const;

export default function ProvePage() {
  const [side, setSide] = useState<"give" | "check" | "view">("give");
  useEffect(() => {
    if (location.hash === "#view-key") setSide("view");
  }, []);
  return (
    <>
      <Card>
        <PanelHead title="Prove" subtitle="A receipt proves the amount of one payment to one person, and nothing else. A view key lets one person, such as your accountant, read this whole account: its balance and every payment, but never spend." />
        <div className="mt-4">
        <Tabs
          value={side}
          onChange={setSide}
          options={[
            { value: "give", label: "Give a receipt" },
            { value: "check", label: "Check a receipt" },
            { value: "view", label: "Share a view key" },
          ]}
        />
        </div>
      </Card>
      {side === "give" ? <Give /> : side === "check" ? <Check /> : <ShareViewKey />}
    </>
  );
}

function Give() {
  const { wallet, view, busy, run } = useWallet();
  const [requestCode, setRequestCode] = useState("");
  const [items, setItems] = useState<{ event: DisclosableEvent; role: "sent" | "received"; amount: bigint | null }[] | null>(null);
  const [pick, setPick] = useState<string>("");
  const [receipt, setReceipt] = useState("");

  useEffect(() => {
    if (wallet) wallet.disclosableTransfers().then(setItems).catch(() => setItems([]));
  }, [wallet]);

  if (!view || !wallet) return <Note>Connect the account that sent or received the payment.</Note>;
  let request: DisclosureRequest | null = null;
  let reqErr = "";
  if (requestCode.trim()) {
    try {
      request = dec<DisclosureRequest>(REQ, requestCode);
    } catch (e) {
      reqErr = errMsg(e);
    }
  }
  const chosen = items?.find((i) => i.event.txHash === pick);

  return (
    <>
      <Card title="1. Paste their request code" subtitle="The person who wants proof creates it on this page (other tab) and sends it to you.">
        <textarea
          value={requestCode}
          onChange={(e) => setRequestCode(e.target.value)}
          rows={3}
          placeholder="pi-request:…"
          className="w-full rounded-md border border-line bg-night p-3 font-mono text-xs outline-none focus:border-signal"
        />
        {reqErr && <Note tone="warn">{reqErr}</Note>}
      </Card>
      <Card title="2. Pick the payment" subtitle={`Private ${wallet.asset.code} transfers you sent or received since you registered (switch asset at the top for others).`}>
        {items === null ? (
          <p className="text-sm text-mist">Loading…</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-mist">No private transfers yet. (Payments into the inbox are public already and need no receipt.)</p>
        ) : (
          <ul className="rows divide-y divide-line text-sm">
            {items.map((i) => (
              <li key={i.event.txHash}>
                <label className={`flex cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-2 ${pick === i.event.txHash ? "bg-signal/10 ring-1 ring-signal" : ""}`}>
                  <span className="flex items-center gap-2">
                    <input type="radio" name="pay" className="h-4 w-4 accent-[#E8A53F]" checked={pick === i.event.txHash} onChange={() => setPick(i.event.txHash)} />
                    {i.role === "received" ? "Received from" : "Sent to"} <AddrLink address={i.role === "received" ? i.event.from : i.event.to} />
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="num">{i.amount !== null ? `${fmt(i.amount)} ${wallet.asset.code}` : ""}</span>
                    <TxLink hash={i.event.txHash} />
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="3. Create the receipt">
        <Button
          disabled={busy || !request || !chosen}
          onClick={() =>
            void run("Creating the receipt…", async (w) => {
              const bundle = await w.receipt(chosen!.event, request!);
              setReceipt(enc(RECEIPT, bundle));
            })
          }
        >
          Create receipt
        </Button>
        {!receipt && (!request || !chosen) && (
          <p className="mt-2 text-sm text-mist">
            {!request && !chosen
              ? "To turn this on: paste their request code in step 1 and pick a payment in step 2."
              : !request
                ? "To turn this on: paste their request code in step 1."
                : "To turn this on: pick the payment in step 2."}
          </p>
        )}
        {receipt && (
          <div className="mt-3 space-y-2">
            <Note tone="ok">Receipt ready. Send this code back to them.</Note>
            <div className="flex items-start gap-2">
              <code className="max-h-24 flex-1 overflow-auto break-all rounded-md bg-night p-2 text-[11px]">{receipt}</code>
              <Copy text={receipt} />
            </div>
          </div>
        )}
      </Card>
    </>
  );
}

function Check() {
  const { asset } = useWallet();
  const [resultAsset, setResultAsset] = useState("");
  const [keys, setKeys] = useState<RecipientKeys | null>(null);
  const [request, setRequest] = useState<DisclosureRequest | null>(null);
  const [receipt, setReceipt] = useState("");
  const [result, setResult] = useState<VerifiedDisclosure | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const provers = useRef(new Map<string, CircuitProver>());

  useEffect(() => {
    const stored = localStorage.getItem(KEYS);
    const k = stored ? recipientKeysFromSecret(fromHex(stored)) : generateRecipientKeys();
    if (!stored) localStorage.setItem(KEYS, toHex32(k.rR));
    setKeys(k);
    const r = localStorage.getItem(`${KEYS}:request`);
    if (r) {
      const req = JSON.parse(r) as DisclosureRequest;
      if (req.pR.x === k.pR.x && req.pR.y === k.pR.y) setRequest(req);
    }
  }, []);

  async function check() {
    if (!keys || !request) return;
    setErr("");
    setResult(null);
    setBusy(true);
    try {
      ensureBrowserBackend();
      const bundle = dec<DisclosureBundle>(RECEIPT, receipt);
      const art = ARTIFACTS[bundle.circuitId as keyof typeof ARTIFACTS];
      if (!art) throw new Error("Unknown receipt type");
      let p = provers.current.get(bundle.circuitId);
      if (!p) {
        p = proverFromArtifact(art.circuit as never, { zk: true });
        provers.current.set(bundle.circuitId, p);
      }
      const { clientFor } = await import("@/lib/wallet");
      const pinnedVk = Uint8Array.from(atob(art.vk.vkBase64), (c) => c.charCodeAt(0));
      // The receipt names its event; try each asset's token until one resolves it.
      let last: unknown = null;
      for (const a of [asset, ...ASSETS.filter((x) => x.code !== asset.code)]) {
        try {
          const c = clientFor(a);
          const v = await verifyDisclosure({ client: c, bundle, request, keys, prover: p, pinnedVk, indexer: (await import("@/lib/archive")).receiptIndexer(c) });
          setResult(v);
          setResultAsset(a.code);
          return;
        } catch (e) {
          last = e;
          if (!(e instanceof DisclosureVerifyError && e.stage === "resolve-event")) throw e;
        }
      }
      throw last;
    } catch (e) {
      setErr(e instanceof DisclosureVerifyError ? `Rejected at ${e.stage}: ${e.message}` : errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Card title="1. Create a request code and send it to them" subtitle="It binds the receipt to you: a receipt made for someone else will not verify here.">
        <Button
          kind={request ? "secondary" : "primary"}
          disabled={!keys}
          onClick={() => {
            const r = newDisclosureRequest(keys!);
            localStorage.setItem(`${KEYS}:request`, JSON.stringify(r));
            setRequest(r);
            setResult(null);
          }}
        >
          {request ? "New request code" : "Create request code"}
        </Button>
        {request && (
          <div className="mt-3 flex items-start gap-2">
            <code className="flex-1 break-all rounded-md bg-night p-2 text-[11px]">{enc(REQ, request)}</code>
            <Copy text={enc(REQ, request)} />
          </div>
        )}
      </Card>
      <Card title="2. Paste the receipt they send back">
        <textarea
          value={receipt}
          onChange={(e) => setReceipt(e.target.value)}
          rows={3}
          placeholder="pi-receipt:…"
          className="w-full rounded-md border border-line bg-night p-3 font-mono text-xs outline-none focus:border-signal"
        />
        <div className="mt-3">
          <Button disabled={busy || !request || !receipt.trim()} onClick={() => void check()}>
            {busy ? "Checking…" : "Check receipt"}
          </Button>
          {!busy && (!request || !receipt.trim()) && (
            <p className="mt-2 text-sm text-mist">
              {!request ? "To turn this on: create a request code in step 1 on this device, send it to the payer, then paste their receipt here." : "To turn this on: paste the receipt they sent you."}
            </p>
          )}
        </div>
        {err && (
          <div className="mt-3">
            <Note tone="warn">{err}</Note>
          </div>
        )}
        {result && (
          <div className="mt-3 space-y-2">
            <Note tone="ok">
              Verified: <AddrLink address={result.disclosingAccount} /> {result.role === "recipient" ? "received" : "sent"}{" "}
              <span className="num font-semibold">{fmt(result.amount)} {resultAsset}</span> in transaction <TxLink hash={result.event.txHash} /> (
              {short(result.event.from, 4)} → {short(result.event.to, 4)}).
            </Note>
            <details className="text-xs text-mist">
              <summary className="cursor-pointer">Checks performed</summary>
              <ul className="mt-1 list-disc pl-5">
                {result.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </details>
          </div>
        )}
      </Card>
    </>
  );
}

function ShareViewKey() {
  const { wallet, view } = useWallet();
  const [shown, setShown] = useState(false);
  const [ok, setOk] = useState(false);
  if (!view || !wallet) return <Note>Connect the account you want to share.</Note>;
  if (!view.registered) return <Note>Register for {wallet.asset.code} first: a view key reads a hidden balance, and this account has none yet.</Note>;
  const code = wallet.viewKey();
  const link = `${location.origin}/view#${code}`;
  return (
    <>
      <Card title={`Your ${wallet.asset.code} view key`} subtitle="Whoever holds it can see this account's hidden balance and the amount of every payment in and out, from the start. It cannot send, withdraw or make any proof.">
        <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-fog">
          <li>One account, one asset: this key reads {short(view.address)}&apos;s {wallet.asset.code} only. Switch asset at the top for another key.</li>
          <li>It can&apos;t be taken back. It keeps reading new payments too, so give it only to someone you&apos;d show your books to.</li>
          <li>They open it on the View page, which checks it against the viewing key your account registered on chain.</li>
        </ul>
        {!shown ? (
          <>
            <label className="flex items-start gap-2 text-sm text-fog">
              <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1" />
              I understand it can read this account&apos;s {wallet.asset.code} activity for good.
            </label>
            <div className="mt-3">
              <Button disabled={!ok} onClick={() => setShown(true)}>Show my view key</Button>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <textarea readOnly value={code} rows={3} aria-label="View key" className="w-full rounded-md border border-line bg-night p-3 font-mono text-xs outline-none" />
            <div className="flex flex-wrap gap-2">
              <Copy text={code} label="Copy the key" />
              <Copy text={link} label="Copy a link to open it" />
            </div>
            <p className="text-xs text-mist">The link keeps the key after the #, which browsers don&apos;t send to any server.</p>
          </div>
        )}
      </Card>
    </>
  );
}
