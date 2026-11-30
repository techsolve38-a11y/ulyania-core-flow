// Parse a pasted payment notification (M-Pesa SMS, bank alert, etc.) using an OpenAI-compatible AI API
// (Google Gemini by default; configure with AI_API_KEY / AI_API_URL / AI_MODEL secrets),
// then match it to a client + active loan and return suggested allocation.
// No DB writes — confirmation happens in the UI.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import {
  matchTransaction,
  allocate,
  normalizePhone,
  extractPhones,
  extractNameTokens,
} from "../_shared/matcher.ts";
import { callWithFallback, modelList, AI_BUSY_MESSAGE } from "../_shared/ai.ts";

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
Return ONLY a JSON object with these fields:
- amount: number (KES, no commas), or null if not found
- phone: string in 254XXXXXXXXX format if a Kenyan phone is present, else null
- sender_name: string (the payer's name in the message) or null
- mpesa_code: string — the transaction reference / confirmation code. For M-Pesa this is the 10-character alphanumeric code at the start of the message (e.g. "SGH7K8L9MN", "TI4ABCD123"). For bank alerts use the reference/transaction ID (e.g. "Ref: FT24...", "Txn ID 9876"). Return null only if truly absent.
- transaction_date: ISO 8601 string (YYYY-MM-DDTHH:mm:ss) of when the payment occurred. Parse Kenyan formats like "19/6/26 at 10:32 AM" or "19-Jun-2026 10:32" into ISO. Assume year 20YY for two-digit years and Africa/Nairobi timezone. Return null only if no date/time is present.
- raw_summary: one short sentence describing the transaction

Do not include any commentary. Respond with JSON only.`;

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
    if (text.length < 10 || text.length > 2000) {
      return new Response(JSON.stringify({ error: "Text must be 10–2000 characters" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // --- Call AI provider (any OpenAI-compatible chat completions API) ---
    // Defaults to Google Gemini's OpenAI-compatible endpoint. To use another provider,
    // set AI_API_URL and AI_MODEL (e.g. OpenAI: https://api.openai.com/v1/chat/completions, gpt-4o-mini).
    const aiKey = Deno.env.get("AI_API_KEY");
    const aiUrl = Deno.env.get("AI_API_URL") ??
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    if (!aiKey) {
      return new Response(JSON.stringify({ error: "AI_API_KEY not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // AI_MODEL is tried first; with the default Gemini endpoint, busy models fall back to others.
    const models = Deno.env.get("AI_API_URL") ? [Deno.env.get("AI_MODEL") ?? "gpt-4o-mini"] : modelList("AI_MODEL");
    const { res: aiRes } = await callWithFallback(models, (model, signal) =>
      fetch(aiUrl, {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${aiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: PARSE_PROMPT },
            { role: "user", content: text },
          ],
          response_format: { type: "json_object" },
        }),
      })
    );

    if (aiRes.status === 429 || aiRes.status >= 500) {
      return new Response(JSON.stringify({ error: AI_BUSY_MESSAGE }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (aiRes.status === 402) {
      return new Response(JSON.stringify({ error: "AI credits exhausted. Check billing with your AI provider." }), {
        status: 402,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!aiRes.ok) {
      const errText = await aiRes.text();
      return new Response(JSON.stringify({ error: `AI error: ${errText}` }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const aiJson = await aiRes.json();
    const content = aiJson?.choices?.[0]?.message?.content ?? "{}";
    let parsedAi: any = {};
    try { parsedAi = JSON.parse(content); } catch { parsedAi = {}; }

    const parsed: Parsed = {
      amount: typeof parsedAi.amount === "number" ? parsedAi.amount : Number(parsedAi.amount) || null,
      phone: normalizePhone(parsedAi.phone) ?? (extractPhones(text)[0] ?? null),
      sender_name: parsedAi.sender_name || null,
      mpesa_code: parsedAi.mpesa_code || null,
      transaction_date: parsedAi.transaction_date || null,
      raw_summary: parsedAi.raw_summary || text.slice(0, 120),
    };

    // --- Match client / loan ---
    const candidates: Candidate[] = [];
    const amount = Number(parsed.amount || 0);
    const phones: string[] = [];
    if (parsed.phone) phones.push(parsed.phone);
    for (const p of extractPhones(text)) if (!phones.includes(p)) phones.push(p);

    let matchedClients: any[] = [];
    if (phones.length > 0) {
      const ors = phones.flatMap((p) => [`phone.eq.${p}`, `mpesa_phone.eq.${p}`]).join(",");
      const { data } = await service
        .from("clients")
        .select("id, client_code, name, phone, mpesa_phone")
        .or(ors);
      matchedClients = (data || []).filter((c: any) => {
        const np = normalizePhone(c.phone);
        const nm = normalizePhone(c.mpesa_phone);
        return phones.some((p) => p === np || p === nm);
      });
    }

    if (matchedClients.length === 0) {
      // Try fuzzy name match
      const tokens = extractNameTokens(parsed.sender_name || text);
      if (tokens.length > 0) {
        const { data } = await service.rpc("match_clients_by_name", {
          _query: tokens.slice(0, 4).join(" "),
          _limit: 5,
        });
        matchedClients = (data || []).filter((c: any) => (c.similarity ?? 0) >= 0.45);
      }
    }

    for (const c of matchedClients) {
      const { data: loans } = await service
        .from("loans")
        .select("id, outstanding_principal, outstanding_interest, outstanding_penalty, status, due_date")
        .eq("client_id", c.id)
        .in("status", ["active", "overdue"])
        .order("status", { ascending: false })
        .order("due_date", { ascending: true });

      const list = (loans || []) as any[];
      if (list.length === 0) {
        candidates.push({
          client_id: c.id,
          client_name: c.name,
          client_code: c.client_code,
          loan_id: null,
          outstanding: 0,
          allocation: null,
          reason: "Matched client has no active loan",
        });
        continue;
      }
      // Take preferred loan (overdue first, oldest)
      const loan = list.find((l: any) => l.status === "overdue") || list[0];
      const outstanding =
        Number(loan.outstanding_principal || 0) +
        Number(loan.outstanding_interest || 0) +
        Number(loan.outstanding_penalty || 0);
      const allocation = amount > 0 ? allocate(amount, loan) : null;
      candidates.push({
        client_id: c.id,
        client_name: c.name,
        client_code: c.client_code,
        loan_id: loan.id,
        outstanding,
        allocation,
        reason: list.length > 1
          ? `Picked ${loan.status} loan (client has ${list.length} active loans — confirm)`
          : `Matched ${loan.status} loan`,
      });
    }

    return new Response(JSON.stringify({ parsed, candidates }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || "Unexpected error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
