// Parse an account statement (M-Pesa/bank PDF, photo, or CSV of any layout) with Google Gemini.
// Returns the transactions for review in the UI and flags rows that already exist in the system.
// No DB writes: importing happens in import-transactions after staff confirm.
//
// Secrets: AI_API_KEY (Google Gemini key). Optional: STATEMENT_AI_MODEL (tried first; falls back to
// the models in _shared/ai.ts when Gemini is busy).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { callWithFallback, modelList, AI_BUSY_MESSAGE } from "../_shared/ai.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const BINARY_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

const PROMPT = `You are reading a financial account statement for Ulyania Investments Ltd, a Kenyan microfinance lender.
It may be an M-Pesa (Paybill/Till) statement, a bank statement, or a ledger export.

Extract EVERY transaction row, across all pages, in the order they appear. Do not skip, merge or invent rows.
Ignore opening/closing balance lines, page totals, summaries and headers.

For each row:
- date: ISO 8601 local time "YYYY-MM-DDTHH:MM:SS" (use 00:00:00 if no time is shown). Kenyan statements use day/month order.
- description: the full details text, including any names and phone numbers, exactly as written.
- reference: the receipt / transaction code (e.g. M-Pesa receipt like "UIU4L8FYFN"), or null if none.
- money_in: amount received into this account (Paid In / Credit / Received), else 0.
- money_out: amount paid out of this account (Withdrawn / Debit / Paid), else 0. Always positive.
- balance: running balance after the row if shown, else null.

Amounts are plain numbers without commas or currency symbols.
account_name and statement_period: only as printed on the statement, else null. Never guess them.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    account_name: { type: "STRING", nullable: true },
    statement_period: { type: "STRING", nullable: true },
    transactions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          date: { type: "STRING" },
          description: { type: "STRING" },
          reference: { type: "STRING", nullable: true },
          money_in: { type: "NUMBER" },
          money_out: { type: "NUMBER" },
          balance: { type: "NUMBER", nullable: true },
        },
        required: ["date", "description", "money_in", "money_out"],
      },
    },
  },
  required: ["transactions"],
};

interface Row {
  date: string;
  description: string;
  reference: string | null;
  money_in: number;
  money_out: number;
  balance: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Statements may list rows oldest-first or newest-first. Count rows whose balance
// doesn't follow from the previous row, trying both orders and keeping the better one.
function balanceMismatches(rows: Row[]): number[] {
  const check = (ordered: Row[], idx: number[]) => {
    const bad: number[] = [];
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1].balance, cur = ordered[i].balance;
      if (prev == null || cur == null) continue;
      if (Math.abs(prev + ordered[i].money_in - ordered[i].money_out - cur) > 0.5) bad.push(idx[i]);
    }
    return bad;
  };
  const idx = rows.map((_, i) => i);
  const fwd = check(rows, idx);
  const rev = check([...rows].reverse(), [...idx].reverse());
  return fwd.length <= rev.length ? fwd : rev;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    // --- Auth: admin / back_office only ---
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!);
    const { data: userData, error: userErr } = await anon.auth.getUser(authHeader.slice(7));
    if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);
    const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: roles } = await service.from("user_roles").select("role").eq("user_id", userData.user.id);
    if (!roles?.some((r: any) => r.role === "admin" || r.role === "back_office")) {
      return json({ error: "Only admin or back office can import statements" }, 403);
    }

    // --- Input ---
    const body = await req.json();
    const mimeType: string = String(body?.mimeType || "");
    const fileBase64: string | undefined = body?.fileBase64;
    const text: string | undefined = body?.text;
    let filePart: Record<string, unknown>;
    if (fileBase64) {
      if (!BINARY_TYPES.includes(mimeType)) return json({ error: `Unsupported file type: ${mimeType || "unknown"}` }, 400);
      if (fileBase64.length * 0.75 > MAX_BYTES) return json({ error: "File is larger than 10 MB" }, 400);
      filePart = { inline_data: { mime_type: mimeType, data: fileBase64 } };
    } else if (typeof text === "string" && text.trim().length > 0) {
      if (text.length > 2_000_000) return json({ error: "File is too large" }, 400);
      filePart = { text: `Statement file contents:\n\n${text}` };
    } else {
      return json({ error: "Upload a PDF, image or CSV statement" }, 400);
    }

    // --- Call Gemini ---
    const key = Deno.env.get("AI_API_KEY");
    if (!key) return json({ error: "AI_API_KEY not configured" }, 500);
    const { res: aiRes } = await callWithFallback(modelList("STATEMENT_AI_MODEL"), (model, signal) =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [filePart, { text: PROMPT }] }],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            responseSchema: SCHEMA,
            maxOutputTokens: 65536,
          },
        }),
      })
    );
    if (aiRes.status === 429 || aiRes.status >= 500) return json({ error: AI_BUSY_MESSAGE }, 503);
    if (!aiRes.ok) return json({ error: `AI error (${aiRes.status}): ${(await aiRes.text()).slice(0, 500)}` }, 502);

    const aiJson = await aiRes.json();
    const candidate = aiJson?.candidates?.[0];
    const out = (candidate?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
    if (candidate?.finishReason === "MAX_TOKENS") {
      return json({ error: "Statement is too long to read in one go. Split it into smaller date ranges and upload each." }, 422);
    }
    let parsed: any;
    try { parsed = JSON.parse(out); } catch { return json({ error: "AI returned an unreadable response, please retry" }, 502); }

    const rows: Row[] = (parsed?.transactions ?? [])
      .map((t: any) => ({
        date: String(t.date ?? ""),
        description: String(t.description ?? "").trim(),
        reference: t.reference ? String(t.reference).trim().toUpperCase() : null,
        money_in: round2(Math.abs(Number(t.money_in) || 0)),
        money_out: round2(Math.abs(Number(t.money_out) || 0)),
        balance: t.balance == null || t.balance === "" ? null : round2(Number(t.balance)),
      }))
      .filter((r: Row) => !isNaN(Date.parse(r.date)) && (r.money_in > 0 || r.money_out > 0));

    if (rows.length === 0) return json({ error: "No transactions found in this statement" }, 422);

    // --- Duplicate detection ---
    // 1) Receipt code already stored (e.g. entered from a pasted SMS or an earlier import).
    const refs = [...new Set(rows.map((r) => r.reference).filter(Boolean))] as string[];
    const knownRefs = new Set<string>();
    for (let i = 0; i < refs.length; i += 200) {
      const chunk = refs.slice(i, i + 200);
      const { data } = await service.from("transactions").select("provider_transaction_id").neq("match_status", "reversed").in("provider_transaction_id", chunk);
      for (const d of data ?? []) knownRefs.add(String(d.provider_transaction_id).toUpperCase());
      // Older rows only mention the code in the description.
      const { data: byDesc } = await service.from("transactions").select("description").neq("match_status", "reversed")
        .or(chunk.map((c) => `description.ilike.%${c}%`).join(","));
      for (const d of byDesc ?? []) for (const c of chunk) if ((d.description ?? "").toUpperCase().includes(c)) knownRefs.add(c);
    }

    // 2) No code: same day + same amount + same direction as an existing row.
    const times = rows.map((r) => Date.parse(r.date));
    const from = new Date(Math.min(...times) - 86400000).toISOString();
    const to = new Date(Math.max(...times) + 86400000).toISOString();
    const existing: { transaction_date: string; credit: number; debit: number }[] = [];
    for (let page = 0; ; page++) {
      const { data } = await service.from("transactions").select("transaction_date, credit, debit")
        .gte("transaction_date", from).lte("transaction_date", to).range(page * 1000, page * 1000 + 999);
      existing.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const keyOf = (day: string, cr: number, dr: number) => `${day}|${round2(cr)}|${round2(dr)}`;
    const existingKeys = new Set(existing.map((e) => keyOf(e.transaction_date.slice(0, 10), Number(e.credit) || 0, Number(e.debit) || 0)));

    const mismatched = new Set(balanceMismatches(rows));
    const result = rows.map((r, i) => {
      let duplicate: "reference" | "amount_date" | null = null;
      if (r.reference && knownRefs.has(r.reference)) duplicate = "reference";
      else if (!r.reference && existingKeys.has(keyOf(r.date.slice(0, 10), r.money_in, r.money_out))) duplicate = "amount_date";
      return { ...r, duplicate, balance_mismatch: mismatched.has(i) };
    });

    return json({
      account_name: parsed?.account_name ?? null,
      statement_period: parsed?.statement_period ?? null,
      transactions: result,
      totals: {
        rows: result.length,
        money_in: round2(result.reduce((s, r) => s + r.money_in, 0)),
        money_out: round2(result.reduce((s, r) => s + r.money_out, 0)),
        duplicates: result.filter((r) => r.duplicate).length,
        balance_mismatches: mismatched.size,
      },
    });
  } catch (e) {
    console.error("parse-statement error:", e);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
});
