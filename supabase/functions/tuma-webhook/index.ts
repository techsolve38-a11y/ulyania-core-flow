// Tuma payment callback receiver.
// verify_jwt = false (Tuma is not a Supabase user); protected by ?secret=<TUMA_CALLBACK_SECRET>.
// NEVER posts to a balance-affecting state — back office must approve in the app.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, extractPayment } from "../_shared/tuma.ts";

const HIGH_CONFIDENCE = 0.55;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  const expected = Deno.env.get("TUMA_CALLBACK_SECRET");
  if (!expected || url.searchParams.get("secret") !== expected) {
    return json({ success: false, message: "Unauthorized" }, 401);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let payload: Record<string, any> = {};
  try {
    payload = await req.json();
  } catch {
    const raw = await req.text().catch(() => "");
    payload = { _unparsed_body: raw };
  }

  console.log("tuma-webhook raw payload:", JSON.stringify(payload));

  try {
    const p = extractPayment(payload);
    console.log("tuma-webhook extracted:", JSON.stringify(p));

    const base = {
      description:
        `Tuma M-Pesa payment${p.payerName ? ` from ${p.payerName}` : ""}` +
        `${p.phone ? ` (${p.phone})` : ""}${p.receipt ? ` — ${p.receipt}` : ""}`,
      credit: p.amount,
      debit: 0,
      payment_provider: "tuma",
      payment_channel: "mpesa",
      payment_phone: p.phone,
      provider_transaction_id: p.receipt,
      provider_reference: p.checkoutRequestId ?? p.merchantRequestId,
      provider_status: p.providerStatus,
      provider_payload: payload,
    };

    // 1) STK-push we initiated: find the pending row by checkout/merchant request id.
    if (p.checkoutRequestId || p.merchantRequestId) {
      const refs = [p.checkoutRequestId, p.merchantRequestId].filter(Boolean) as string[];
      const { data: existing } = await supabase
        .from("transactions")
        .select("id, match_status")
        .eq("payment_provider", "tuma")
        .in("provider_reference", refs)
        .limit(1)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase
          .from("transactions")
          .update({
            ...base,
            provider_reference: refs[0],
            match_status: existing.match_status === "posted" ? "posted" : "pending_approval",
            match_reason: "Tuma STK push callback received — awaiting back-office approval",
            matched_at: new Date().toISOString(),
            transaction_date: new Date().toISOString(),
          })
          .eq("id", existing.id);
        if (error) console.error("update pending tx failed:", error.message);
        return json({ success: true, message: "Callback received" });
      }
    }

    // 2) Organic paybill payment — try fuzzy client match by payer name.
    let clientId: string | null = null;
    let loanId: string | null = null;
    let confidence = 0;
    let reason = "Organic paybill payment — no payer name to match";
    let status: "matched" | "unmatched" = "unmatched";
    let suggestions: string[] = [];
    let loanNote: string | null = null;

    if (p.payerName) {
      const { data: matches, error: matchErr } = await supabase.rpc("match_clients_by_name", {
        _query: p.payerName,
        _limit: 3,
      });
      if (matchErr) console.error("match_clients_by_name failed:", matchErr.message);

      const list = (matches || []) as Array<{ id: string; name: string; client_code: string; similarity: number }>;
      suggestions = list.map((c) => c.id);

      const top = list[0];
      const runnerUp = list[1];
      const clearWinner = !!top && top.similarity >= HIGH_CONFIDENCE &&
        (!runnerUp || top.similarity - runnerUp.similarity >= 0.15);

      if (clearWinner) {
        status = "matched";
        clientId = top.id;
        confidence = Number(top.similarity);
        reason = `Matched by payer name "${p.payerName}" to ${top.name} (${top.client_code}), similarity ${(confidence * 100).toFixed(0)}%`;

        const { data: loans } = await supabase
          .from("loans")
          .select("id")
          .eq("client_id", top.id)
          .in("status", ["active", "overdue"]);

        if ((loans || []).length === 1) {
          loanId = loans![0].id;
        } else {
          loanNote = (loans || []).length === 0
            ? `Client ${top.client_code} has no active loan — a human must choose where this payment goes.`
            : `Client ${top.client_code} has ${loans!.length} active loans — a human must choose which loan this payment applies to.`;
          reason += `. ${loanNote}`;
        }
      } else if (list.length > 0) {
        confidence = Number(top?.similarity ?? 0);
        reason = `Ambiguous payer name "${p.payerName}" — ${list.length} possible clients, manual review required`;
      } else {
        reason = `No client matched payer name "${p.payerName}"`;
      }
    }

    const { data: inserted, error: insertErr } = await supabase
      .from("transactions")
      .insert({
        ...base,
        transaction_date: new Date().toISOString(),
        running_balance: 0,
        match_status: status,
        match_confidence: confidence,
        match_reason: reason,
        client_id: clientId,
        loan_id: loanId,
        matched_at: status === "matched" ? new Date().toISOString() : null,
      })
      .select("id")
      .maybeSingle();

    if (insertErr) {
      // Partial unique index on (provider_transaction_id, payment_provider) → already processed.
      if (insertErr.code === "23505") {
        console.log("Duplicate Tuma callback ignored:", p.receipt);
        return json({ success: true, message: "Callback received" });
      }
      console.error("insert transaction failed:", insertErr.message);
      return json({ success: true, message: "Callback received" });
    }

    if (inserted && (status === "unmatched" || loanNote)) {
      await supabase.from("suspense_notes").insert({
        transaction_id: inserted.id,
        note:
          `Tuma paybill payment KES ${p.amount} from ${p.payerName ?? "unknown payer"}` +
          `${p.phone ? ` (${p.phone})` : ""}${p.receipt ? `, receipt ${p.receipt}` : ""}. ` +
          (loanNote ?? reason),
        suggested_client_ids: suggestions,
      });
    }

    return json({ success: true, message: "Callback received" });
  } catch (e) {
    console.error("tuma-webhook error:", (e as Error).message);
    // Always 200 so Tuma does not retry forever on our own bugs.
    return json({ success: true, message: "Callback received" });
  }
});
