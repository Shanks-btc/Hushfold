"use client";

import { useState } from "react";
import {
  auditTransferRecipientChannel,
  auditTransferSenderChannel,
  auditorPublicKey,
  hybridFetchEvents,
  pointToBytes,
  randomScalar,
  type ConfidentialEvent,
  type TransferEvent,
} from "stellar-confidential-token-sdk";
import { AddrLink, Button, Card, Copy, Field, Note, TxLink } from "@/components/ui";
import { DEPLOYMENT, POOL_SERVICE_URL } from "@/lib/config";
import { errMsg, fmt } from "@/lib/format";

interface Row {
  ev: TransferEvent;
  amount: bigint;
  side: "sender" | "recipient" | "both";
}

const MAX_AMOUNT = 1n << 127n;

function parseSecret(s: string): bigint {
  const t = s.trim();
  if (/^0x[0-9a-fA-F]+$/.test(t)) return BigInt(t);
  if (/^\d+$/.test(t)) return BigInt(t);
  throw new Error("Paste the auditor secret as a decimal number or 0x hex");
}

export default function AuditorPage() {
  const [secret, setSecret] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [scanned, setScanned] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [generated, setGenerated] = useState<{ secret: string; pub: string } | null>(null);
  const [regId, setRegId] = useState<number | null>(null);
  const [regErr, setRegErr] = useState("");
  const [registering, setRegistering] = useState(false);

  async function registerKey() {
    if (!generated) return;
    setRegErr("");
    setRegistering(true);
    try {
      const r = await fetch(`${POOL_SERVICE_URL}/auditors`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ point: generated.pub }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? r.statusText);
      setRegId(j.auditorId);
    } catch (e) {
      setRegErr(errMsg(e));
    } finally {
      setRegistering(false);
    }
  }

  async function scan() {
    setErr("");
    setBusy(true);
    try {
      const k = parseSecret(secret);
      const { ChainClient } = await import("stellar-confidential-token-sdk");
      const client = new ChainClient({
        rpcUrl: DEPLOYMENT.rpcUrl,
        networkPassphrase: DEPLOYMENT.networkPassphrase,
        contracts: { token: DEPLOYMENT.ctoken, verifier: DEPLOYMENT.verifier, auditor: DEPLOYMENT.auditorRegistry },
      } as never);
      const { events } = await hybridFetchEvents(client, undefined, { fromLedger: DEPLOYMENT.deployedAtLedger });
      const transfers = (events as ConfidentialEvent[]).filter((e): e is TransferEvent => e.type === "transfer");
      setScanned(transfers.length);
      const out: Row[] = [];
      for (const ev of transfers) {
        let s: bigint | null = null;
        let r: bigint | null = null;
        try {
          const a = auditTransferSenderChannel(k, ev).amount;
          if (a < MAX_AMOUNT) s = a;
        } catch {}
        try {
          const a = auditTransferRecipientChannel(k, ev).amount;
          if (a < MAX_AMOUNT) r = a;
        } catch {}
        // A wrong key yields a random field element: far outside the amount range.
        if (s !== null && r !== null && s === r) out.push({ ev, amount: s, side: "both" });
        else if (s !== null) out.push({ ev, amount: s, side: "sender" });
        else if (r !== null) out.push({ ev, amount: r, side: "recipient" });
      }
      setRows(out.reverse());
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Auditor</h1>
      <Card
        title="Read the payments you audit"
        subtitle="Every confidential transfer carries two encrypted copies of its amount: one for the sender's auditor, one for the recipient's. Each account picks its auditor when it registers."
      >
        <div className="space-y-3">
          <Field label="Auditor secret" value={secret} onChange={setSecret} placeholder="decimal or 0x hex" mono hint="Stays in this browser. Decryption runs locally." />
          <Button disabled={busy || !secret} onClick={() => void scan()}>
            {busy ? "Scanning…" : "Decrypt transfers"}
          </Button>
          {err && <Note tone="warn">{err}</Note>}
        </div>
      </Card>
      {rows && (
        <Card title={`${rows.length} of ${scanned} transfers decrypt under this key`} subtitle="About the last week of the token's history. Transfers audited by someone else stay unreadable.">
          {rows.length === 0 ? (
            <p className="text-sm text-neutral-500">None. This key audits none of the recent transfers.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {rows.map((r) => (
                <li key={r.ev.txHash} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <AddrLink address={r.ev.from} /> → <AddrLink address={r.ev.to} />
                    <span className="ml-2 text-xs text-neutral-500">via {r.side === "both" ? "both channels" : `${r.side}'s channel`}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="num font-medium">{fmt(r.amount)} USDC</span>
                    <TxLink hash={r.ev.txHash} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <Card title="Create an auditor key for your business" subtitle="Generate it here and keep the secret. Registering it gives it a new auditor id; accounts that register with that id are readable by you and no one else.">
        <Button
          kind="secondary"
          onClick={() => {
            const k = randomScalar();
            setGenerated({ secret: "0x" + k.toString(16), pub: Buffer.from(pointToBytes(auditorPublicKey(k))).toString("hex") });
            setRegId(null);
          }}
        >
          Generate a key pair
        </Button>
        {generated && (
          <div className="mt-3 space-y-2 text-xs">
            <Note tone="warn">Save the secret now. It is not stored anywhere and cannot be recovered.</Note>
            <div className="flex items-center gap-2">
              <span className="w-16 text-neutral-500">Secret</span>
              <code className="flex-1 break-all">{generated.secret}</code>
              <Copy text={generated.secret} />
            </div>
            <div className="flex items-center gap-2">
              <span className="w-16 text-neutral-500">Public</span>
              <code className="flex-1 break-all">{generated.pub}</code>
              <Copy text={generated.pub} />
            </div>
            <div className="pt-1">
              <Button disabled={registering || regId !== null} onClick={() => void registerKey()}>
                {registering ? "Registering…" : regId !== null ? "Registered" : "Register this key"}
              </Button>
            </div>
            {regId !== null && (
              <Note tone="ok">
                Registered as auditor id <b>{regId}</b>. Your accounts choose it when they register (Balance page, &quot;Auditor id&quot;).
              </Note>
            )}
            {regErr && <Note tone="warn">{regErr}</Note>}
          </div>
        )}
      </Card>
    </>
  );
}
