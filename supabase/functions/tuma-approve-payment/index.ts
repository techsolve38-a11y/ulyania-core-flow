// Back-office approval / rejection of an incoming payment.
// Uses the service role (must touch transactions + loans together) but re-checks the caller's role first.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/tuma.ts";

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
    const callerSupabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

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

    const { data: alloc, error: postError } = await callerSupabase.rpc("post_existing_payment", {
      _transaction_id: transactionId,
      _client_id: clientId,
      _loan_id: loanId,
    });
    if (postError) return json({ error: postError.message }, 400);

    return json({ success: true, allocation: alloc, message: "Payment posted" });
  } catch (e) {
    console.error("tuma-approve-payment error:", (e as Error).message);
    return json({ error: (e as Error).message }, 500);
  }
});
