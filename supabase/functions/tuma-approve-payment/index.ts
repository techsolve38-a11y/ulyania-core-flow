// Back-office approval / rejection of an incoming payment.
// Uses the service role (must touch transactions + loans together) but re-checks the caller's role first.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, allocate } from "../_shared/tuma.ts";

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
    const isStaff = (roles || []).some((r) => ["admin", "back_office"].includes(r.role as string));
    if (!isStaff) return json({ error: "Only admin or back office can approve payments" }, 403);

    const body = await req.json().catch(() => ({}));
    const action: string = body.action;
    const transactionId: string | undefined = body.transaction_id;
    if (!transactionId) return json({ error: "transaction_id is required" }, 400);

    const { data: tx } = await supabase
      .from("transactions")
      .select("id, credit, match_status, client_id, loan_id, provider_transaction_id")
      .eq("id", transactionId)
      .maybeSingle();
    if (!tx) return json({ error: "Transaction not found" }, 404);
    if (tx.match_status === "posted") return json({ error: "This payment has already been posted" }, 409);
    if (tx.match_status === "rejected") return json({ error: "This payment was already rejected" }, 409);

    const now = new Date().toISOString();

    // ---- Reject ----
    if (action === "reject") {
      const reason: string = (body.rejection_reason || "").trim();
      if (reason.length < 3) return json({ error: "A rejection reason is required" }, 400);

      const { error } = await supabase
        .from("transactions")
        .update({
          match_status: "rejected",
          rejection_reason: reason,
          reviewed_at: now,
          reviewed_by: user.id,
          updated_by: user.id,
        })
        .eq("id", transactionId);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, message: "Payment rejected" });
    }

    if (action !== "approve") return json({ error: "action must be 'approve' or 'reject'" }, 400);

    // ---- Approve & post ----
    const clientId: string | null = body.client_id ?? tx.client_id;
    const loanId: string | null = body.loan_id ?? tx.loan_id;
    if (!clientId || !loanId) return json({ error: "A client and loan must be selected before posting" }, 400);

    // Re-fetch live balances — never trust what the page had.
    const { data: loan } = await supabase
      .from("loans")
      .select("id, client_id, status, outstanding_principal, outstanding_interest, outstanding_penalty, total_due")
      .eq("id", loanId)
      .maybeSingle();
    if (!loan) return json({ error: "Loan not found" }, 404);
    if (loan.client_id !== clientId) return json({ error: "Loan does not belong to the selected client" }, 400);

    const amount = Number(tx.credit || 0);
    if (amount <= 0) return json({ error: "Transaction has no credit amount" }, 400);

    const alloc = allocate(amount, loan);

    const { error: loanErr } = await supabase
      .from("loans")
      .update({
        outstanding_penalty: Number(loan.outstanding_penalty || 0) - alloc.penalty,
        outstanding_interest: Number(loan.outstanding_interest || 0) - alloc.interest,
        outstanding_principal: Number(loan.outstanding_principal || 0) - alloc.principal,
        total_due: Math.max(0, Number(loan.total_due || 0) - (alloc.penalty + alloc.interest + alloc.principal)),
        status:
          Number(loan.outstanding_penalty || 0) + Number(loan.outstanding_interest || 0) +
            Number(loan.outstanding_principal || 0) - (alloc.penalty + alloc.interest + alloc.principal) <= 0
            ? "closed"
            : loan.status,
        updated_at: now,
      })
      .eq("id", loanId);
    if (loanErr) return json({ error: `Could not update loan balances: ${loanErr.message}` }, 500);

    const { error: txErr } = await supabase
      .from("transactions")
      .update({
        match_status: "posted",
        client_id: clientId,
        loan_id: loanId,
        allocation: alloc,
        posted_at: now,
        posted_by: user.id,
        reviewed_at: now,
        reviewed_by: user.id,
        updated_by: user.id,
        matched_at: now,
      })
      .eq("id", transactionId);

    if (txErr) {
      // Roll the balances back so we never leave a loan credited without a posted ledger row.
      await supabase
        .from("loans")
        .update({
          outstanding_penalty: loan.outstanding_penalty,
          outstanding_interest: loan.outstanding_interest,
          outstanding_principal: loan.outstanding_principal,
          total_due: loan.total_due,
          status: loan.status,
        })
        .eq("id", loanId);
      return json({ error: `Could not post the transaction: ${txErr.message}` }, 500);
    }

    if (alloc.unallocated > 0) {
      await supabase.from("suspense_notes").insert({
        transaction_id: transactionId,
        note: `Overpayment: KES ${alloc.unallocated.toFixed(2)} of this payment exceeds the loan's outstanding balance and was NOT applied. Manual handling required (refund or transfer to another loan).`,
        suggested_client_ids: [clientId],
        created_by: user.id,
      });
    }

    return json({ success: true, allocation: alloc, message: "Payment posted" });
  } catch (e) {
    console.error("tuma-approve-payment error:", (e as Error).message);
    return json({ error: (e as Error).message }, 500);
  }
});
