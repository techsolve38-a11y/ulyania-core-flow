// Shared auto-matching engine for incoming credit transactions.
// Used by import-transactions (on import) and automatch-sweep (cron).

import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface MatchResult {
  match_status: "auto_matched" | "suspense";
  match_confidence: number;
  match_reason: string;
  client_id: string | null;
  loan_id: string | null;
  allocation: { penalty: number; interest: number; principal: number; unallocated: number } | null;
  suggested_client_ids: string[];
}

interface ClientRow {
  id: string;
  client_code: string;
  name: string;
  phone: string | null;
  mpesa_phone: string | null;
}

interface LoanRow {
  id: string;
  client_id: string;
  outstanding_principal: number;
  outstanding_interest: number;
  outstanding_penalty: number;
  status: string;
  due_date: string | null;
}

const PHONE_REGEX = /(?:\+?254|0)(7\d{8}|1\d{8})/g;

export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  // Canonical: 254XXXXXXXXX (12 digits)
  if (digits.startsWith("254")) return digits.slice(0, 12);
  if (digits.startsWith("0") && digits.length >= 10) return "254" + digits.slice(1, 10);
  if (digits.length === 9) return "254" + digits;
  return digits;
}

export function extractPhones(description: string): string[] {
  const found = new Set<string>();
  const matches = description.matchAll(PHONE_REGEX);
  for (const m of matches) {
    const norm = normalizePhone(m[0]);
    if (norm) found.add(norm);
  }
  return [...found];
}

// Extract candidate name tokens (uppercase words length>=3, skip noise)
const NOISE = new Set([
  "MPESA", "M-PESA", "RECEIVED", "FROM", "TO", "PAY", "BILL", "TILL", "CONFIRMED",
  "KSH", "KES", "TXN", "REF", "TRANS", "TRANSACTION", "DEPOSIT", "TRANSFER",
  "PAYMENT", "ACCOUNT", "VIA", "ON", "AT", "THE", "AND", "FOR", "OF", "NEW",
  "BALANCE", "IS", "YOUR", "HAS", "BEEN", "TRANSACTIONAL",
]);

export function extractNameTokens(description: string): string[] {
  return description
    .toUpperCase()
    .replace(/[^A-Z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !NOISE.has(t));
}

export async function matchTransaction(
  supabase: SupabaseClient,
  tx: { id: string; description: string | null; credit: number | null; debit: number | null },
): Promise<MatchResult | null> {
  // Only match credit (incoming money) transactions
  if (!tx.credit || tx.credit <= 0) return null;
  const description = tx.description || "";

  // 1) Phone match
  const phones = extractPhones(description);
  if (phones.length > 0) {
    const { data: phoneMatches } = await supabase
      .from("clients")
      .select("id, client_code, name, phone, mpesa_phone")
      .or(phones.map((p) => `phone.eq.${p},mpesa_phone.eq.${p}`).join(","));

    const phoneClients = (phoneMatches || []) as ClientRow[];
    // Also match by normalized comparison client-side (DB might store 07.. format)
    const candidates = phoneClients.filter((c) => {
      const np = normalizePhone(c.phone);
      const nm = normalizePhone(c.mpesa_phone);
      return phones.some((p) => p === np || p === nm);
    });

    if (candidates.length === 1) {
      return await buildAutoMatch(supabase, tx, candidates[0], 0.95, `Phone ${phones[0]} matched ${candidates[0].client_code}`);
    }
    if (candidates.length > 1) {
      return {
        match_status: "suspense",
        match_confidence: 0.6,
        match_reason: `Phone ${phones[0]} matched ${candidates.length} clients`,
        client_id: null,
        loan_id: null,
        allocation: null,
        suggested_client_ids: candidates.map((c) => c.id),
      };
    }
  }

  // 2) Fuzzy name match via pg_trgm RPC-style query
  const tokens = extractNameTokens(description);
  if (tokens.length > 0) {
    // Join top tokens as search string, take best 3 by similarity
    const searchString = tokens.slice(0, 4).join(" ");
    const { data: nameMatches } = await supabase.rpc("match_clients_by_name", {
      _query: searchString,
      _limit: 3,
    });

    const nameCandidates = (nameMatches || []) as Array<ClientRow & { similarity: number }>;
    if (nameCandidates.length === 1 && nameCandidates[0].similarity >= 0.55) {
      const c = nameCandidates[0];
      return await buildAutoMatch(supabase, tx, c, Math.min(0.9, 0.5 + c.similarity / 2), `Name "${c.name}" matched (sim ${c.similarity.toFixed(2)})`);
    }
    if (nameCandidates.length >= 1) {
      return {
        match_status: "suspense",
        match_confidence: nameCandidates[0].similarity,
        match_reason: `Fuzzy name match found ${nameCandidates.length} candidates`,
        client_id: null,
        loan_id: null,
        allocation: null,
        suggested_client_ids: nameCandidates.map((c) => c.id),
      };
    }
  }

  // 3) No candidates
  return {
    match_status: "suspense",
    match_confidence: 0,
    match_reason: "No phone or name match found",
    client_id: null,
    loan_id: null,
    allocation: null,
    suggested_client_ids: [],
  };
}

async function buildAutoMatch(
  supabase: SupabaseClient,
  tx: { credit: number | null },
  client: ClientRow,
  confidence: number,
  reason: string,
): Promise<MatchResult> {
  // Find active/overdue loan for client (oldest overdue first, then oldest active)
  const { data: loans } = await supabase
    .from("loans")
    .select("id, client_id, outstanding_principal, outstanding_interest, outstanding_penalty, status, due_date")
    .eq("client_id", client.id)
    .in("status", ["active", "overdue"])
    .order("status", { ascending: false }) // overdue > active alphabetically? force overdue first below
    .order("due_date", { ascending: true });

  const loanList = (loans || []) as LoanRow[];
  // Prefer overdue
  const overdue = loanList.filter((l) => l.status === "overdue");
  const active = loanList.filter((l) => l.status === "active");
  const ordered = [...overdue, ...active];

  if (ordered.length === 0) {
    return {
      match_status: "suspense",
      match_confidence: confidence,
      match_reason: `${reason}, but ${client.client_code} has no active loan`,
      client_id: client.id,
      loan_id: null,
      allocation: null,
      suggested_client_ids: [client.id],
    };
  }

  if (ordered.length > 1) {
    return {
      match_status: "suspense",
      match_confidence: confidence,
      match_reason: `${reason}, but ${client.client_code} has ${ordered.length} active loans — choose one`,
      client_id: client.id,
      loan_id: null,
      allocation: null,
      suggested_client_ids: [client.id],
    };
  }

  const loan = ordered[0];
  const allocation = allocate(tx.credit || 0, loan);
  return {
    match_status: "auto_matched",
    match_confidence: confidence,
    match_reason: reason,
    client_id: client.id,
    loan_id: loan.id,
    allocation,
    suggested_client_ids: [client.id],
  };
}

// Strict Penalty → Interest → Principal allocation
export function allocate(
  amount: number,
  loan: { outstanding_penalty: number; outstanding_interest: number; outstanding_principal: number },
): { penalty: number; interest: number; principal: number; unallocated: number } {
  let remaining = amount;
  const penalty = Math.min(remaining, Number(loan.outstanding_penalty) || 0);
  remaining -= penalty;
  const interest = Math.min(remaining, Number(loan.outstanding_interest) || 0);
  remaining -= interest;
  const principal = Math.min(remaining, Number(loan.outstanding_principal) || 0);
  remaining -= principal;
  return { penalty, interest, principal, unallocated: remaining };
}

// Persist match result to transaction row (+ suspense note if needed)
export async function applyMatchResult(
  supabase: SupabaseClient,
  txId: string,
  result: MatchResult,
): Promise<void> {
  await supabase
    .from("transactions")
    .update({
      client_id: result.client_id,
      loan_id: result.loan_id,
      match_status: result.match_status,
      match_confidence: result.match_confidence,
      match_reason: result.match_reason,
      allocation: result.allocation,
    })
    .eq("id", txId);

  if (result.match_status === "suspense") {
    await supabase.from("suspense_notes").insert({
      transaction_id: txId,
      note: result.match_reason,
      suggested_client_ids: result.suggested_client_ids,
    });
  }
}

export function createServiceClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}
