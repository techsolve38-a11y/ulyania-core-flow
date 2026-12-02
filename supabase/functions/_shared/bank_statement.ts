// Reader for the bank account statement CSV (Co-op Bank paybill 885713 export):
//   Transaction Details,Transaction Ref,Value Date,Credit,Debit,Balance
//   UKQDO30Y8K 885713# Petronila kadogo indeje/DkMvRFx,S61326710,26/11/2026,"1,000.00", ,"36,127.75"
//   APP/MPESA/2547XXXXXXXX/A9082F438ED83/2547XXXXXXXX/,54443709,26/11/2026, ,"10,000.00","41,442.75"
//   TRANSACTION + SMS CHARGE,54443709,26/11/2026, ,76.51,"41,366.24"

export type StatementKind = "payment" | "payout" | "charge" | "other_credit" | "other_debit";

export interface StatementLine {
  kind: StatementKind;
  details: string;
  ref: string;               // bank's Transaction Ref
  date: string;              // YYYY-MM-DD
  credit: number;
  debit: number;
  balance: number | null;
  mpesa_code: string | null; // payments
  payer_name: string | null; // payments
  phone: string | null;      // payouts (254...)
  channel: string | null;    // payouts: MPESA / AIRTELMONEY
}

/** Minimal CSV parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", inQ = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

const num = (v: string | undefined) => {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
};

function toIsoDate(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (!m) return null;
  let y = +m[3]; if (y < 100) y += 2000;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${y}-${p(+m[2])}-${p(+m[1])}`;
}

/** True if the text looks like this bank statement export. */
export function isBankStatement(text: string): boolean {
  const head = text.replace(/^﻿/, "").slice(0, 300).toLowerCase();
  return head.includes("transaction details") && head.includes("value date") && head.includes("credit") && head.includes("debit");
}

export function parseBankStatement(text: string): StatementLine[] {
  const rows = parseCsv(text);
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.findIndex((h) => h === name);
  const iDet = col("transaction details"), iRef = col("transaction ref"), iDate = col("value date");
  const iCr = col("credit"), iDr = col("debit"), iBal = col("balance");
  if (iDet < 0 || iDate < 0 || iCr < 0 || iDr < 0) throw new Error("This doesn't look like the bank statement export (missing columns).");

  const out: StatementLine[] = [];
  for (const r of rows.slice(1)) {
    const details = (r[iDet] ?? "").trim();
    if (!details || /^grand total/i.test(details)) continue;
    const date = toIsoDate(r[iDate] ?? "");
    if (!date) continue;
    const credit = num(r[iCr]), debit = num(r[iDr]);
    const base = {
      details, ref: (r[iRef] ?? "").trim(), date, credit, debit,
      balance: iBal >= 0 && r[iBal]?.trim() ? num(r[iBal]) : null,
      mpesa_code: null, payer_name: null, phone: null, channel: null,
    };

    const pay = details.match(/^([A-Z0-9]{10})\s+\d+#\s*([^/]*)/);
    if (credit > 0 && pay) {
      const name = pay[2].trim();
      out.push({
        ...base, kind: "payment", mpesa_code: pay[1],
        // "COOP TO PAYBILL" etc. are channels, not people.
        payer_name: name && !/\bTO PAYBILL\b/i.test(name) ? name : null,
      });
      continue;
    }
    const payout = details.match(/^APP\/([A-Z]+)\/(\d{9,12})\//i);
    if (debit > 0 && payout) {
      const d = payout[2];
      out.push({ ...base, kind: "payout", channel: payout[1].toUpperCase(),
        phone: d.startsWith("254") ? d : d.startsWith("0") ? "254" + d.slice(1) : d });
      continue;
    }
    if (debit > 0 && /\bCHARGE\b/i.test(details)) { out.push({ ...base, kind: "charge" }); continue; }
    out.push({ ...base, kind: credit > 0 ? "other_credit" : "other_debit" });
  }
  return out;
}
