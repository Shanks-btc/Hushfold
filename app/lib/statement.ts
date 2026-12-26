/** A plain CSV statement of one account's hidden-balance history, for an accountant. */
import type { Activity } from "@/lib/wallet";
import { DEPLOYMENT as D } from "@/lib/config";
import { fmt } from "@/lib/format";

const closeTimes = new Map<number, string>();
async function closedAt(ledger: number): Promise<string> {
  if (!closeTimes.has(ledger)) {
    const r = await fetch(`${D.horizonUrl}/ledgers/${ledger}`).then((x) => x.json()).catch(() => ({}));
    closeTimes.set(ledger, (r as { closed_at?: string }).closed_at ?? "");
  }
  return closeTimes.get(ledger)!;
}

const WHAT: Record<Activity["kind"], string> = {
  received: "received privately",
  sent: "sent privately",
  deposit: "moved in from a public balance",
  withdraw: "withdrawn to a public balance",
  register: "registered",
  merge: "made received funds spendable",
};

export async function statementCsv(activity: Activity[], account: string, asset: string): Promise<string> {
  const rows = [...activity].reverse(); // oldest first
  const times = await Promise.all(rows.map((a) => closedAt(a.ledger)));
  let running = 0n;
  const lines = [["date_utc", "ledger", "what", "counterparty", "amount", "asset", "hidden_balance_after", "transaction"].join(",")];
  rows.forEach((a, i) => {
    const signed = a.amount === null ? null : a.kind === "received" || a.kind === "deposit" ? a.amount : a.kind === "register" || a.kind === "merge" ? 0n : -a.amount;
    if (signed !== null) running += signed;
    lines.push([times[i], a.ledger, WHAT[a.kind], a.counterparty ?? "", signed === null ? "" : a.kind === "register" || a.kind === "merge" ? "" : fmt(signed).replace(/,/g, ""), asset, fmt(running).replace(/,/g, ""), a.txHash].join(","));
  });
  return `# Hushfold statement: ${asset} hidden balance of ${account}, ${D.network}\n# amounts decrypted in the browser; each row links to its transaction by hash\n${lines.join("\n")}\n`;
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
