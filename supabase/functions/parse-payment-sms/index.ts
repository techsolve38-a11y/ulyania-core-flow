// Read one or more pasted payment notifications (M-Pesa / bank paybill alerts),
// match each to a client + active loan, and flag ones already recorded.
// Known formats are read by rules (instant); anything else goes to the AI in a
// single request (OpenAI-compatible API; Gemini by default via AI_API_KEY).
// No DB writes — staff confirm and post in the UI.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import {
  allocate,
  normalizePhone,
  extractPhones,
  extractNameTokens,
} from "../_shared/matcher.ts";
import { callWithFallback, modelList, AI_BUSY_MESSAGE } from "../_shared/ai.ts";
import { parseByRules, splitMessages } from "../_shared/sms_rules.ts";

const MAX_MESSAGES = 60;

interface Parsed {
  amount: number | null;
  phone: string | null;
  sender_name: string | null;
  mpesa_code: string | null;
  transaction_date: string | null;
  raw_summary: string;
}

interface Candidate {
  client_id: string;
  client_name: string;
  client_code: string;
  loan_id: string | null;
  outstanding: number;
  allocation: { penalty: number; interest: number; principal: number; unallocated: number } | null;
  reason: string;
}

const PARSE_PROMPT = `You extract payment data from Kenyan payment notification messages (M-Pesa, Equity, KCB, Co-op, Absa, etc.).
You get a numbered list of messages. Return ONLY a JSON object {"payments": [...]} with one entry per message, in the same order, each with:
- index: the message number you were given
- amount: number (KES, no commas), or null if not found
- phone: string in 254XXXXXXXXX format if a Kenyan phone is present, else null
- sender_name: the payer's name, or null
- mpesa_code: the transaction reference / confirmation code (M-Pesa: 10 capital letters/digits, e.g. "SGH7K8L9MN"; banks: the reference / transaction ID). null only if truly absent.
- transaction_date: local Kenyan time as YYYY-MM-DDTHH:mm:ss (no timezone). Kenyan dates are day/month order; two-digit years are 20YY. null if absent.
- raw_summary: one short sentence describing the transaction
No commentary. JSON only.`;

type Source = "rules" | "ai" | null;
interface Item {
  index: number;
  text: string;
  parsed: Parsed | null;
  source: Source;
  error: string | null;
  duplicate: "already_recorded" | "repeated_in_paste" | null;
  candidates: Candidate[];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Fill in `parsed` for the given items using one AI request. Returns an error message, or null. */
async function parseWithAi(items: Item[]): Promise<string | null> {
  const aiKey = Deno.env.get("AI_API_KEY");
  if (!aiKey) return "Couldn't read this message automatically (AI not configured). Enter it by hand.";
  const aiUrl = Deno.env.get("AI_API_URL") ?? "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
  const models = Deno.env.get("AI_API_URL") ? [Deno.env.get("AI_MODEL") ?? "gpt-4o-mini"] : modelList("AI_MODEL");
  const list = items.map((it, i) => `${i + 1}. ${it.text}`).join("\n\n");

  const { res } = await callWithFallback(models, (model, signal) =>
    fetch(aiUrl, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${aiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: PARSE_PROMPT }, { role: "user", content: list }],
        response_format: { type: "json_object" },
      }),
    }), { budgetMs: 90_000, attemptMs: 45_000, minAttemptMs: 20_000 });
  if (res.status === 429 || res.status >= 500) return AI_BUSY_MESSAGE;
  if (!res.ok) return `AI error (${res.status})`;

  let out: any = {};
  try {
    const j = await res.json();
    out = JSON.parse(j?.choices?.[0]?.message?.content ?? "{}");
  } catch { return "The AI gave an unreadable answer. Try again."; }
  const arr: any[] = Array.isArray(out) ? out : Array.isArray(out?.payments) ? out.payments : [out];

  arr.forEach((p, i) => {
    const it = items[(Number(p?.index) || i + 1) - 1];
    if (!it || !p) return;
    const amount = typeof p.amount === "number" ? p.amount : Number(String(p.amount ?? "").replace(/,/g, "")) || null;
    it.parsed = {
      amount,
      phone: normalizePhone(p.phone) ?? (extractPhones(it.text)[0] ?? null),
      sender_name: p.sender_name || null,
      mpesa_code: p.mpesa_code ? String(p.mpesa_code).trim().toUpperCase() : null,
      transaction_date: p.transaction_date || null,
      raw_summary: p.raw_summary || it.text.slice(0, 120),
    };
    it.source = "ai";
  });
  return null;
}

async function findCandidates(service: any, parsed: Parsed, text: string): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  const amount = Number(parsed.amount || 0);
  const phones: string[] = [];
  if (parsed.phone) phones.push(parsed.phone);
  for (const p of extractPhones(text)) if (!phones.includes(p)) phones.push(p);

  let matchedClients: any[] = [];
  let matchedBy = "Phone match";
  if (phones.length > 0) {
    const ors = phones.flatMap((p) => [`phone.eq.${p}`, `mpesa_phone.eq.${p}`, `phone.eq.0${p.slice(3)}`, `mpesa_phone.eq.0${p.slice(3)}`]).join(",");
    const { data } = await service.from("clients").select("id, client_code, name, phone, mpesa_phone").or(ors);
    matchedClients = (data || []).filter((c: any) => {
      const np = normalizePhone(c.phone);
      const nm = normalizePhone(c.mpesa_phone);
      return phones.some((p) => p === np || p === nm);
    });
  }
  if (matchedClients.length === 0) {
    const tokens = extractNameTokens(parsed.sender_name || text);
    if (tokens.length > 0) {
      const { data } = await service.rpc("match_clients_by_name", { _query: tokens.slice(0, 4).join(" "), _limit: 5 });
      matchedClients = (data || []).filter((c: any) => (c.similarity ?? 0) >= 0.45);
      matchedBy = "Name match — check";
    }
  }

  await Promise.all(matchedClients.map(async (c) => {
    const { data: loans } = await service
      .from("loans")
      .select("id, outstanding_principal, outstanding_interest, outstanding_penalty, status, due_date")
      .eq("client_id", c.id)
      .in("status", ["active", "overdue"])
      .order("status", { ascending: false })
      .order("due_date", { ascending: true });
    const list = (loans || []) as any[];
    if (list.length === 0) {
      candidates.push({ client_id: c.id, client_name: c.name, client_code: c.client_code, loan_id: null,
        outstanding: 0, allocation: null, reason: "No active loan" });
      return;
    }
    const loan = list.find((l: any) => l.status === "overdue") || list[0];
    const outstanding = Number(loan.outstanding_principal || 0) + Number(loan.outstanding_interest || 0) + Number(loan.outstanding_penalty || 0);
    candidates.push({
      client_id: c.id, client_name: c.name, client_code: c.client_code, loan_id: loan.id, outstanding,
      allocation: amount > 0 ? allocate(amount, loan) : null,
      reason: list.length > 1 ? `${matchedBy}; ${list.length} active loans — check` : matchedBy,
    });
  }));
  return candidates;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseService = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const service = createClient(supabaseUrl, supabaseService);
    const { data: roles } = await service
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const userRoles = (roles || []).map((r: any) => r.role);
    if (!userRoles.includes("admin") && !userRoles.includes("back_office")) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (text.length < 10 || text.length > 30000) {
      return json({ error: "Paste between 10 and 30,000 characters" }, 400);
    }
    const messages = splitMessages(text);
    if (messages.length === 0) return json({ error: "No payment messages found" }, 400);
    if (messages.length > MAX_MESSAGES) {
      return json({ error: `Paste at most ${MAX_MESSAGES} messages at a time (found ${messages.length})` }, 400);
    }

    // 1) Known formats: read by rules.
    const items: Item[] = messages.map((m, index) => {
      const r = parseByRules(m);
      return { index, text: m, parsed: r, source: r ? "rules" : null, error: null, duplicate: null, candidates: [] };
    });

    // 2) Anything else: one AI request for all of them — unless the caller asked for the
    //    fast pass only (it then sends those messages back in a second request).
    const needAi = items.filter((it) => !it.parsed);
    if (body?.ai === false) {
      for (const it of needAi) it.error = "needs_ai";
    } else if (needAi.length > 0) {
      const aiError = await parseWithAi(needAi);
      if (aiError) for (const it of needAi) if (!it.parsed) it.error = aiError;
    }

    // 3) Already recorded? (same reference code in the system, or twice in this paste)
    const codes = [...new Set(items.map((it) => it.parsed?.mpesa_code).filter(Boolean))] as string[];
    const known = new Set<string>();
    if (codes.length) {
      const { data } = await service.from("transactions").select("provider_transaction_id").in("provider_transaction_id", codes);
      for (const d of data || []) known.add(String(d.provider_transaction_id).toUpperCase());
      const { data: byDesc } = await service.from("transactions").select("description")
        .or(codes.map((c) => `description.ilike.%${c}%`).join(","));
      for (const d of byDesc || []) for (const c of codes) if ((d.description || "").toUpperCase().includes(c)) known.add(c);
    }
    const seen = new Set<string>();
    for (const it of items) {
      const c = it.parsed?.mpesa_code;
      if (!c) continue;
      if (known.has(c)) it.duplicate = "already_recorded";
      else if (seen.has(c)) it.duplicate = "repeated_in_paste";
      seen.add(c);
    }

    // 4) Match each to a client + loan, in parallel.
    await Promise.all(items.map(async (it) => {
      if (it.parsed && !it.duplicate) it.candidates = await findCandidates(service, it.parsed, it.text);
    }));

    return json({ items });

  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || "Unexpected error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
