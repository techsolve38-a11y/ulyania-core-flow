// Rule-based reader for payment notifications, so common formats don't need AI.
// Handles the bank paybill alerts Ulyania receives and standard M-Pesa messages:
//   "Confirmed. KES. 2,000.00 to ULYANIA ... Via MPESA Ref UIU4L8FYFN by JANE DOE on 04-11-2026 at 19:28.Thank you."
//   "Confirmed. KES. 500.00 from JANE DOE. 254712345678 received Ref. UIU4L8FYFN on 30-09-2026 at 14:30. Thank you"
//   "UIU4L8FYFN Confirmed. Ksh2,500.00 received from JANE DOE 0712345678 on 30/9/26 at 5:48 PM. New ..."

export interface RuleParsed {
  amount: number | null;
  phone: string | null;
  sender_name: string | null;
  mpesa_code: string | null;
  transaction_date: string | null; // naive Nairobi clock time, YYYY-MM-DDTHH:MM:00
  raw_summary: string;
}

const PHONE = String.raw`(?:\+?254|0)[17]\d{8}`;

function toPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const d = raw.replace(/\D/g, "");
  if (d.startsWith("254") && d.length === 12) return d;
  if (d.startsWith("0") && d.length === 10) return "254" + d.slice(1);
  return null;
}

function cleanName(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const n = raw.replace(/\s+/g, " ")
    .replace(/\s*(?:Phone|Tel|Mobile)(?:\s*(?:No|Number))?\.?:?(?:\s+\S+)?\s*$/i, "")
    .replace(/[.,]+$/, "").trim();
  return n.length >= 2 ? n : null;
}

function parseDate(text: string): string | null {
  const m = text.match(/\bon\s+(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\s+at\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (!m) return null;
  const day = +m[1], month = +m[2];
  let year = +m[3];
  if (year < 100) year += 2000;
  let hour = +m[4];
  const minute = +m[5];
  const ampm = m[6]?.toUpperCase();
  if (ampm === "PM" && hour < 12) hour += 12;
  if (ampm === "AM" && hour === 12) hour = 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${year}-${p(month)}-${p(day)}T${p(hour)}:${p(minute)}:00`;
}

/** Returns a result only when amount, reference code and date were all found. */
export function parseByRules(text: string): RuleParsed | null {
  // Money going out (a payout) is never an incoming payment.
  if (parseOutgoing(text)) return null;
  const t = text.replace(/\s+/g, " ").trim();

  const amountM = t.match(/\b(?:KES|Ksh|KSh|KShs?)\.?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const amount = amountM ? Number(amountM[1].replace(/,/g, "")) : null;

  // Reference: "Ref CODE" / "Ref. CODE", or an M-Pesa code at the start ("CODE Confirmed").
  // M-Pesa codes are 10 capital letters/digits (some have no digits at all).
  const codeM = t.match(/\bRef\.?\s+([A-Z0-9]{10})\b/) || t.match(/^([A-Z0-9]{10})\s+Confirmed/);
  const code = codeM && /[A-Z]/.test(codeM[1]) ? codeM[1] : null;

  const date = parseDate(t);

  // Payer: "by NAME [PHONE] on", "from NAME. PHONE received", "received from NAME PHONE on"
  let name: string | null = null;
  let phone: string | null = null;
  const LABEL = String.raw`(?:Phone|Tel|Mobile)(?:\s*(?:No|Number))?\.?:?`;
  let m = t.match(new RegExp(String.raw`\bby\s+(.+?)\s*(?:${LABEL}\s*)?(${PHONE})?\s+on\s+\d`, "i"));
  if (m) { name = cleanName(m[1]); phone = toPhone(m[2]); }
  if (!name) {
    m = t.match(new RegExp(String.raw`\bfrom\s+(.+?)[.,]?\s+(${PHONE})\b`, "i"));
    if (m) { name = cleanName(m[1]); phone = toPhone(m[2]); }
  }
  if (!name) {
    m = t.match(/\bfrom\s+(.+?)[.,]?\s+received\b/i);
    if (m) name = cleanName(m[1]);
  }
  if (!phone) {
    const any = t.match(new RegExp(PHONE));
    phone = toPhone(any?.[0]);
  }

  if (!amount || amount <= 0 || !code || !date) return null;
  return {
    amount,
    phone,
    sender_name: name,
    mpesa_code: code,
    transaction_date: date,
    raw_summary: `KES ${amount.toLocaleString("en-KE")} from ${name ?? phone ?? "unknown payer"}`,
  };
}

/** Split a paste that may hold several notifications into one string per message. */
export function splitMessages(text: string): string[] {
  const t = text.replace(/\r/g, "").trim();
  if (!t) return [];
  // A new message starts at "Confirmed" (optionally after an M-Pesa code), "Dear ..." or
  // "Your transaction of" (payouts),
  // after a line ending in "Thank you", or after a blank line.
  const marked = t
    .replace(/(?:\b[A-Z0-9]{10}\s+)?Confirmed\b|\bDear\s|\bYour transaction of\b/g, (m) => `\u0000${m}`)
    .replace(/(thank you\.?)[ \t]*(?:\n|(?=[A-Z0-9]))/gi, "$1\u0000")
    .replace(/\n[ \t]*\n/g, "\u0000");
  return marked
    .split("\u0000")
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 15);
}

export interface OutgoingParsed {
  amount: number;
  phone: string | null;
  payee_name: string | null;
  mpesa_code: string | null;
  bank_ref: string | null;
  transaction_date: string | null; // naive Nairobi clock time
}

/**
 * Money going OUT of the business account (a payout), e.g.
 *   "Your transaction of Kshs. 5000.0 has been credited to 2547XXXXXXXX Robai Abonga. Ref. EQA72897F81E7AD.
 *    MPESA Ref. UG2R39V7LW on 02/07/2026 at 9:00:41."
 *   "UG2R39V7LW Confirmed. Ksh5,000.00 sent to JANE DOE 0712345678 on 2/7/26 at 9:00 AM. ..."
 * Returns null when the message is not a payout.
 */
export function parseOutgoing(text: string): OutgoingParsed | null {
  const t = text.replace(/\s+/g, " ").trim();
  if (!/\b(?:has been credited to|credited to|sent to|paid to)\b/i.test(t)) return null;
  if (/\breceived\b/i.test(t) && !/credited to/i.test(t)) return null;

  const amountM = t.match(/\b(?:KES|Kshs?|KShs?)\.?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const amount = amountM ? Number(amountM[1].replace(/,/g, "")) : 0;
  if (!(amount > 0)) return null;

  const codeM = t.match(/\bMPESA\s+Ref\.?\s+([A-Z0-9]{10})\b/i) || t.match(/^([A-Z0-9]{10})\s+Confirmed/);
  const mpesa_code = codeM && /[A-Z]/.test(codeM[1]) ? codeM[1].toUpperCase() : null;
  const bankM = t.match(/\bRef\.?\s+([A-Z0-9]{12,20})\b/);
  const bank_ref = bankM && bankM[1] !== mpesa_code ? bankM[1] : null;

  let phone: string | null = null, payee: string | null = null;
  const m = t.match(new RegExp(String.raw`\b(?:credited|sent|paid) to\s+(?:(${PHONE})\s+)?(.+?)(?:\s+(${PHONE}))?(?:\.\s|\s+on\s+\d|\s+Ref\b|$)`, "i"));
  if (m) {
    phone = toPhone(m[1] || m[3]);
    payee = cleanName(m[2]);
  }
  if (!phone) phone = toPhone(t.match(new RegExp(PHONE))?.[0]);

  return { amount, phone, payee_name: payee, mpesa_code, bank_ref, transaction_date: parseDate(t) };
}
