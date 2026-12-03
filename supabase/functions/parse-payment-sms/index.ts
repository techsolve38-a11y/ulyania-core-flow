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
import { parseByRules, parseOutgoing, splitMessages, type OutgoingParsed } from "../_shared/sms_rules.ts";
import { isBankStatement, parseBankStatement, type StatementLine } from "../_shared/bank_statement.ts";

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
  confident?: boolean;
  /** How the payment would be split if posted to this candidate. */
  split?: { loan: number; loan_fees: number; next_loan_fee: number; credit: number; fee_payment: number; fees_due: number };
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

type Source = "rules" | "ai" | "statement" | null;
interface PayoutInfo extends OutgoingParsed {
  /** disburse: client with an approved application · recorded: already in the system ·
   *  no_application: client found but nothing approved to disburse · expense: payee isn't a client */
  status: "disburse" | "recorded" | "no_application" | "expense";
  client: { id: string; name: string; client_code: string } | null;
  applications: { id: string; principal: number; loan_type: string | null; duration_weeks: number | null; fees_deducted: number }[];
  note: string | null;
}

interface Item {
  kind?: "payment" | "payout";
  payout?: PayoutInfo;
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
  let confidentId: string | null = null;
  if (phones.length > 0) {
    const ors = phones.flatMap((p) => [`phone.eq.${p}`, `mpesa_phone.eq.${p}`, `phone.eq.0${p.slice(3)}`, `mpesa_phone.eq.0${p.slice(3)}`]).join(",");
    const { data } = await service.from("clients").select("id, client_code, name, phone, mpesa_phone").or(ors);
    matchedClients = (data || []).filter((c: any) => {
      const np = normalizePhone(c.phone);
      const nm = normalizePhone(c.mpesa_phone);
      return phones.some((p) => p === np || p === nm);
    });
  }
  if (matchedClients.length === 1) confidentId = matchedClients[0].id;
  if (matchedClients.length === 0) {
    const tokens = extractNameTokens(parsed.sender_name || text);
    if (tokens.length > 0) {
      const { data } = await service.rpc("match_clients_by_name", { _query: tokens.slice(0, 4).join(" "), _limit: 5 });
      matchedClients = (data || []).filter((c: any) => (c.similarity ?? 0) >= 0.45);
      matchedBy = "Name match — check";
      // Clear winner: strong match well ahead of the next one.
      const [top, second] = matchedClients;
      if (top && top.similarity >= 0.6 && (!second || top.similarity - second.similarity >= 0.15)) {
        confidentId = top.id;
        matchedBy = "Name match";
      }
    }
  }

  await Promise.all(matchedClients.map(async (c: any) => {
    const { data: loans } = await service
      .from("loans")
      .select("id, outstanding_principal, outstanding_interest, outstanding_penalty, status, due_date")
      .eq("client_id", c.id)
      .in("status", ["active", "overdue"])
      .order("status", { ascending: false })
      .order("due_date", { ascending: true });
    const list = (loans || []) as any[];
    if (list.length === 0) {
      const { data: due } = await service.rpc("client_fees_due_before_payout", { _client_id: c.id });
      const feesDue = Number(due?.to_pay ?? 0);
      candidates.push({ client_id: c.id, client_name: c.name, client_code: c.client_code, loan_id: null,
        outstanding: 0, allocation: null,
        reason: feesDue > 0 ? `No active loan — fees due KES ${feesDue.toLocaleString("en-KE")}` : "No active loan",
        // A payment equal to the fees due from a clearly matched client is almost certainly the fees.
        confident: c.id === confidentId && feesDue > 0 && Math.abs(amount - feesDue) < 1,
        split: { loan: 0, loan_fees: 0, next_loan_fee: 0, credit: 0, fee_payment: amount, fees_due: feesDue } });
      return;
    }
    const loan = list.find((l: any) => l.status === "overdue") || list[0];
    const outstanding = Number(loan.outstanding_principal || 0) + Number(loan.outstanding_interest || 0) + Number(loan.outstanding_penalty || 0);
    // Same order as posting: loan balance, then unpaid fees on this loan, then next loan's
    // processing fee (less anything already set aside), then held credit.
    const toLoan = Math.min(amount, outstanding);
    let extra = Math.max(0, amount - toLoan);
    let loanFees = 0, nextFee = 0;
    if (extra > 0) {
      const [{ data: unpaid }, { data: held }, { data: feeCfg }] = await Promise.all([
        service.from("loan_fees").select("amount_due, amount_paid").eq("loan_id", loan.id),
        service.from("client_credits").select("amount").eq("client_id", c.id).eq("kind", "fee_prepaid").is("applied_loan_id", null),
        service.from("app_settings").select("value").eq("key", "fees").maybeSingle(),
      ]);
      loanFees = Math.min(extra, (unpaid || []).reduce((s2: number, f: any) => s2 + Math.max(0, Number(f.amount_due) - Number(f.amount_paid)), 0));
      extra -= loanFees;
      const heldSum = (held || []).reduce((s2: number, h: any) => s2 + Number(h.amount), 0);
      nextFee = Math.min(extra, Math.max(0, Number(feeCfg?.value?.processingFee ?? 500) - heldSum));
      extra -= nextFee;
    }
    const split = { loan: toLoan, loan_fees: loanFees, next_loan_fee: nextFee, credit: extra, fee_payment: 0, fees_due: 0 };
    candidates.push({
      client_id: c.id, client_name: c.name, client_code: c.client_code, loan_id: loan.id, outstanding,
      allocation: amount > 0 ? allocate(amount, loan) : null,
      split,
      reason: list.length > 1 ? `${matchedBy}; ${list.length} active loans — check` : (c.id === confidentId ? matchedBy : "Possible name match — check"),
      confident: c.id === confidentId && list.length === 1,
    });
  }));
  return candidates.sort((a, b) => Number(!!b.confident) - Number(!!a.confident));
}

/** Reference codes already in the system (stored as provider id, or mentioned in a description). */
async function knownCodes(service: any, codes: string[]): Promise<Set<string>> {
  const known = new Set<string>();
  for (let i = 0; i < codes.length; i += 100) {
    const chunk = codes.slice(i, i + 100);
    const { data } = await service.from("transactions").select("provider_transaction_id").neq("match_status", "reversed").in("provider_transaction_id", chunk);
    for (const d of data || []) known.add(String(d.provider_transaction_id).toUpperCase());
    const { data: byDesc } = await service.from("transactions").select("description").neq("match_status", "reversed")
      .or(chunk.map((c) => `description.ilike.%${c}%`).join(","));
    for (const d of byDesc || []) for (const c of chunk) if ((d.description || "").toUpperCase().includes(c)) known.add(c);
  }
  return known;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};

interface OtherLine extends StatementLine {
  status: "recorded" | "new" | "not_found" | "review";
  note: string | null;
  expense_receipt?: string;
}

/** Bank statement CSV: client payments become review items; payouts and charges are checked against records. */
async function handleStatement(service: any, csv: string): Promise<Response> {
  if (csv.length > 2_000_000) return json({ error: "Statement file is too large" }, 400);
  if (!isBankStatement(csv)) return json({ error: "This isn't the bank statement export (expected columns: Transaction Details, Transaction Ref, Value Date, Credit, Debit, Balance)." }, 400);
  let lines: StatementLine[];
  try { lines = parseBankStatement(csv); } catch (e) { return json({ error: e instanceof Error ? e.message : "Couldn't read the statement" }, 400); }
  if (lines.length === 0) return json({ error: "No transactions found in the statement" }, 400);

  // Client payments → same review items as pasted SMS.
  const payments = lines.filter((l) => l.kind === "payment");
  const items: Item[] = payments.map((l, index) => ({
    index,
    text: l.details,
    source: "statement",
    error: null,
    duplicate: null,
    candidates: [],
    parsed: {
      amount: l.credit,
      phone: null,
      sender_name: l.payer_name,
      mpesa_code: l.mpesa_code,
      transaction_date: `${l.date}T12:00:00`,
      raw_summary: `KES ${l.credit.toLocaleString("en-KE")} from ${l.payer_name ?? "unknown payer"} (bank statement ${l.ref})`,
    },
  }));
  const known = await knownCodes(service, [...new Set(payments.map((l) => l.mpesa_code!))]);
  const seen = new Set<string>();
  for (const it of items) {
    const c = it.parsed!.mpesa_code!;
    if (known.has(c)) it.duplicate = "already_recorded";
    else if (seen.has(c)) it.duplicate = "repeated_in_paste";
    seen.add(c);
  }
  await Promise.all(items.map(async (it) => {
    if (!it.duplicate) it.candidates = await findCandidates(service, it.parsed!, it.parsed!.sender_name ?? "");
  }));

  // Payouts: a loan disbursed to that phone for that amount within ±5 days, or a disbursement entry.
  const others: OtherLine[] = [];
  const usedLoans = new Set<string>();
  // A payout may be the loan amount, or the loan amount less fees deducted at payout.
  const { data: feeRow } = await service.from("app_settings").select("value").eq("key", "fees").maybeSingle();
  const reg = Number(feeRow?.value?.registrationFee ?? 200), proc = Number(feeRow?.value?.processingFee ?? 500);
  const deductions = [0, proc, proc + reg, reg];
  for (const l of lines.filter((x) => x.kind !== "payment")) {
    if (l.kind === "payout") {
      const local = l.phone ? "0" + l.phone.slice(3) : null;
      const { data: clients } = l.phone
        ? await service.from("clients").select("id, name, client_code")
            .or(`phone.eq.${l.phone},mpesa_phone.eq.${l.phone},phone.eq.${local},mpesa_phone.eq.${local}`)
        : { data: [] };
      let note: string | null = null, status: OtherLine["status"] = "not_found";
      for (const c of clients || []) {
        const { data: loans } = await service.from("loans").select("id, principal, disbursed_at")
          .eq("client_id", c.id).gte("disbursed_at", addDays(l.date, -5)).lte("disbursed_at", addDays(l.date, 6));
        let deducted = 0;
        const hit = (loans || []).find((ln: any) => !usedLoans.has(ln.id) &&
          deductions.some((d) => { const ok = Math.abs(Number(ln.principal) - d - l.debit) < 1; if (ok) deducted = d; return ok; }));
        if (hit) {
          usedLoans.add(hit.id); status = "recorded";
          note = `Loan to ${c.name} (${c.client_code})` +
            (deducted ? ` — KES ${deducted.toLocaleString("en-KE")} fees deducted at payout (loan KES ${Number(hit.principal).toLocaleString("en-KE")})` : "");
          break;
        }
        note = `Paid to ${c.name} (${c.client_code}) — no matching loan disbursement found`;
      }
      if (status === "not_found" && !note) note = l.phone ? "Phone not linked to any client" : null;
      others.push({ ...l, status, note });
    } else if (l.kind === "charge") {
      const receipt = `BANKCHG-${l.ref}`;
      const { data: ex } = await service.from("expenses").select("id").eq("receipt_number", receipt).limit(1);
      others.push({ ...l, status: ex && ex.length ? "recorded" : "new", note: null, expense_receipt: receipt });
    } else {
      others.push({ ...l, status: "review", note: "Not a client payment, payout or bank charge — check by hand" });
    }
  }

  return json({
    items,
    statement: {
      from: lines[0].date,
      to: lines[lines.length - 1].date,
      total_credit: lines.reduce((s, l) => s + l.credit, 0),
      total_debit: lines.reduce((s, l) => s + l.debit, 0),
      others,
    },
  });
}

/** Payout: a client's loan disbursement (approved application) or, if the payee isn't a client, an expense. */
async function resolvePayout(service: any, it: Item): Promise<void> {
  const po = it.payout!;
  let clients: any[] = [];
  if (po.phone) {
    const local = "0" + po.phone.slice(3);
    const { data } = await service.from("clients").select("id, name, client_code")
      .or(`phone.eq.${po.phone},mpesa_phone.eq.${po.phone},phone.eq.${local},mpesa_phone.eq.${local}`);
    clients = data || [];
  }
  if (clients.length === 0 && po.payee_name) {
    const { data } = await service.rpc("match_clients_by_name", { _query: po.payee_name, _limit: 3 });
    const list = (data || []).filter((c: any) => (c.similarity ?? 0) >= 0.6);
    if (list.length && (list.length === 1 || list[0].similarity - list[1].similarity >= 0.15)) clients = [list[0]];
  }
  if (clients.length === 0) { po.status = "expense"; po.note = "Payee is not a client"; return; }
  const c = clients[0];
  po.client = { id: c.id, name: c.name, client_code: c.client_code };

  const when = po.transaction_date ? new Date(`${po.transaction_date}+03:00`) : new Date();
  const from = new Date(when.getTime() - 5 * 86400000).toISOString(), to = new Date(when.getTime() + 6 * 86400000).toISOString();
  const { data: feeRow } = await service.from("app_settings").select("value").eq("key", "fees").maybeSingle();
  const reg = Number(feeRow?.value?.registrationFee ?? 200), proc = Number(feeRow?.value?.processingFee ?? 500);
  const deductions = [0, proc, proc + reg, reg];
  const matches = (principal: number) => deductions.find((d) => Math.abs(principal - d - po.amount) < 1);

  // Already disbursed in the app?
  const { data: loans } = await service.from("loans").select("id, principal, disbursed_at")
    .eq("client_id", c.id).neq("status", "reversed").gte("disbursed_at", from).lte("disbursed_at", to);
  const done = (loans || []).find((l: any) => matches(Number(l.principal)) !== undefined);
  if (done) { po.status = "recorded"; po.note = `Loan of KES ${Number(done.principal).toLocaleString("en-KE")} already disbursed`; return; }

  const { data: apps } = await service.from("loan_applications")
    .select("id, principal, loan_type, duration_weeks, status")
    .eq("client_id", c.id).eq("status", "approved").is("disbursed_loan_id", null).order("created_at", { ascending: false });
  po.applications = (apps || []).map((a: any) => ({
    id: a.id, principal: Number(a.principal), loan_type: a.loan_type, duration_weeks: a.duration_weeks,
    fees_deducted: matches(Number(a.principal)) ?? 0,
  })).sort((a: any, b: any) => Number(matches(b.principal) !== undefined) - Number(matches(a.principal) !== undefined));
  if (po.applications.length) {
    po.status = "disburse";
    const exact = matches(po.applications[0].principal) !== undefined;
    po.note = exact ? null : `Amount differs from the approved application (KES ${po.applications[0].principal.toLocaleString("en-KE")}) — check`;
  } else {
    po.status = "no_application";
    po.note = `${c.name} has no approved application to disburse`;
  }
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
    if (typeof body?.csv === "string") return await handleStatement(service, body.csv);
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
      const out = parseOutgoing(m);
      if (out) {
        return { kind: "payout", index, text: m, source: "rules", error: null, duplicate: null, candidates: [],
          parsed: { amount: out.amount, phone: out.phone, sender_name: out.payee_name, mpesa_code: out.mpesa_code,
                    transaction_date: out.transaction_date, raw_summary: `Payout KES ${out.amount.toLocaleString("en-KE")} to ${out.payee_name ?? out.phone ?? "unknown"}` },
          payout: { ...out, status: "expense", client: null, applications: [], note: null } } as Item;
      }
      const r = parseByRules(m);
      return { kind: "payment", index, text: m, parsed: r, source: r ? "rules" : null, error: null, duplicate: null, candidates: [] };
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
      const { data } = await service.from("transactions").select("provider_transaction_id").neq("match_status", "reversed").in("provider_transaction_id", codes);
      for (const d of data || []) known.add(String(d.provider_transaction_id).toUpperCase());
      const { data: byDesc } = await service.from("transactions").select("description").neq("match_status", "reversed")
        .or(codes.map((c) => `description.ilike.%${c}%`).join(","));
      for (const d of byDesc || []) for (const c of codes) if ((d.description || "").toUpperCase().includes(c)) known.add(c);
    }
    const payoutCodes = items.filter((it) => it.kind === "payout" && it.parsed?.mpesa_code).map((it) => it.parsed!.mpesa_code!);
    if (payoutCodes.length) {
      const { data: ex } = await service.from("expenses").select("receipt_number").in("receipt_number", payoutCodes);
      for (const e of ex || []) known.add(String(e.receipt_number).toUpperCase());
    }
    const seen = new Set<string>();
    for (const it of items) {
      const c = it.parsed?.mpesa_code;
      if (!c) continue;
      if (known.has(c)) it.duplicate = "already_recorded";
      else if (seen.has(c)) it.duplicate = "repeated_in_paste";
      seen.add(c);
    }

    // 4) Match each to a client + loan (payments) or decide what a payout is, in parallel.
    await Promise.all(items.map(async (it) => {
      if (it.kind === "payout") { if (!it.duplicate) await resolvePayout(service, it); return; }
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
