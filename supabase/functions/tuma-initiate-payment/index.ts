// Staff-initiated STK push via Tuma. Requires an authenticated Supabase user.
// Creates a transactions row at match_status = 'pending_approval' — never posts.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, tumaFetch, normalizePhone, pick } from "../_shared/tuma.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const { data: { user } } = await supabase.auth.getUser(authHeader.replace("Bearer ", ""));
    if (!user) return json({ error: "Unauthorized" }, 401);

    const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles || []).some((r) =>
      ["admin", "back_office", "field_officer"].includes(r.role as string)
    );
    if (!allowed) return json({ error: "Not permitted" }, 403);

    const body = await req.json().catch(() => ({}));
    const loanId: string | undefined = body.loan_id;
    const amount = Number(body.amount);
    if (!loanId || !isFinite(amount) || amount <= 0) {
      return json({ error: "loan_id and a positive amount are required" }, 400);
    }

    const { data: loan } = await supabase
      .from("loans")
      .select("id, client_id, client_code, status")
      .eq("id", loanId)
      .maybeSingle();
    if (!loan) return json({ error: "Loan not found" }, 404);
    if (!["active", "overdue"].includes(loan.status)) {
      return json({ error: "Payment requests can only be sent for active or overdue loans" }, 400);
    }

    const { data: client } = await supabase
      .from("clients")
      .select("id, name, phone, mpesa_phone, assigned_officer_id")
      .eq("id", loan.client_id)
      .maybeSingle();
    if (!client) return json({ error: "Client not found" }, 404);
    const isFieldOfficer = (roles || []).some((r) => r.role === "field_officer");
    const isPrivileged = (roles || []).some((r) => ["admin", "back_office"].includes(r.role as string));
    if (isFieldOfficer && !isPrivileged && client.assigned_officer_id !== user.id) {
      return json({ error: "This client is not assigned to you" }, 403);
    }

    const phone = normalizePhone(body.phone || client.mpesa_phone || client.phone);
    if (!phone) return json({ error: "No valid phone number for this client" }, 400);

    const res = await tumaFetch("/payment/stk-push", {
      method: "POST",
      body: JSON.stringify({
        phone_number: phone,
        amount: Math.round(amount),
        account_reference: loan.client_code,
        transaction_desc: `Loan repayment ${loan.client_code}`,
      }),
    });
    const text = await res.text();
    let parsed: Record<string, any> = {};
    try { parsed = JSON.parse(text); } catch { /* ignore */ }

    if (!res.ok) {
      console.error("Tuma STK push failed:", res.status, text);
      return json({ error: "Payment request failed", details: parsed?.message ?? text }, 502);
    }

    const checkoutRequestId = pick(parsed, [
      "checkout_request_id", "checkoutRequestId", "CheckoutRequestID",
      "merchant_request_id", "merchantRequestId", "MerchantRequestID",
    ]);

    const { data: tx, error: txErr } = await supabase
      .from("transactions")
      .insert({
        transaction_date: new Date().toISOString(),
        description: `Tuma STK push to ${client.name} (${phone}) — KES ${amount}`,
        credit: amount,
        debit: 0,
        running_balance: 0,
        match_status: "pending_approval",
        match_confidence: 1,
        match_reason: "Staff-initiated STK push — awaiting payment confirmation and back-office approval",
        client_id: client.id,
        loan_id: loan.id,
        payment_provider: "tuma",
        payment_channel: "mpesa",
        payment_phone: phone,
        provider_reference: checkoutRequestId ? String(checkoutRequestId) : null,
        provider_status: "requested",
        provider_payload: parsed,
        created_by: user.id,
      })
      .select("id")
      .maybeSingle();

    if (txErr) {
      console.error("insert pending tx failed:", txErr.message);
      return json({ error: "Could not record the payment request" }, 500);
    }

    return json({
      success: true,
      transaction_id: tx?.id ?? null,
      checkout_request_id: checkoutRequestId ?? null,
      message: "Payment request sent. It still needs back-office approval once paid.",
    });
  } catch (e) {
    console.error("tuma-initiate-payment error:", (e as Error).message);
    return json({ error: (e as Error).message }, 500);
  }
});
