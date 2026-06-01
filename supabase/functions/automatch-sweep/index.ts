// Periodic auto-match sweep. Processes all transactions still in 'unmatched' status.
import { matchTransaction, applyMatchResult, createServiceClient } from "../_shared/matcher.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createServiceClient();

    // Pull up to 500 unmatched credit transactions
    const { data: rows, error } = await supabase
      .from("transactions")
      .select("id, description, credit, debit")
      .eq("match_status", "unmatched")
      .gt("credit", 0)
      .limit(500);

    if (error) throw error;

    let auto = 0, suspense = 0, skipped = 0;
    for (const tx of rows || []) {
      const result = await matchTransaction(supabase, tx);
      if (!result) { skipped++; continue; }
      await applyMatchResult(supabase, tx.id, result);
      if (result.match_status === "auto_matched") auto++;
      else suspense++;
    }

    // Mark debits as skipped so we don't re-scan them
    await supabase
      .from("transactions")
      .update({ match_status: "skipped", match_reason: "Debit transaction" })
      .eq("match_status", "unmatched")
      .gt("debit", 0);

    return new Response(JSON.stringify({ scanned: rows?.length || 0, auto, suspense, skipped }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
