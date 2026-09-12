# Fix "Failed to send a request to the Edge Function" for AI payment parsing

## What I found (inspection, no changes made)

**Function the frontend calls:** `parse-payment-sms`

**Where it's referenced:**
- `src/components/payments/PastePaymentDialog.tsx` line 109 — the only caller, invoked via `supabase.functions.invoke("parse-payment-sms", { body: { text } })` when you click "Parse with AI".

**What it does:**
- `supabase/functions/parse-payment-sms/index.ts` exists and is complete.
- It requires a signed-in admin/back-office user (401 otherwise), sends the pasted SMS to Lovable AI (Gemini), extracts amount / phone / sender / M-Pesa code / date, then matches the client by phone or fuzzy name, picks their active loan, and suggests a penalty → interest → principal allocation.
- It makes no writes — posting happens later via the `record_manual_payment` RPC when you confirm.

**Why it fails in production:**
- The backend instance serving the published app currently has **no edge functions deployed at all** — so `invoke("parse-payment-sms")` never reaches a function and the client reports "Failed to send a request to the Edge Function".
- The function source code **does exist** in the project (`supabase/functions/parse-payment-sms/index.ts` plus its shared dependency `supabase/functions/_shared/matcher.ts`). Nothing is missing — it just needs to be deployed.
- On this project's Lovable Cloud backend the same function responds 401 (deployed, correctly requiring auth), which confirms the code itself works once deployed.

## Plan

1. Deploy all project edge functions from the existing source (no code changes):
   - `parse-payment-sms` (fixes the reported error)
   - `tuma-webhook`, `tuma-initiate-payment`, `tuma-approve-payment`, `import-transactions`, `manage-users`, `automatch-sweep` — the frontend also calls these, so they would fail the same way if absent.
2. Verify: call `parse-payment-sms` unauthenticated and confirm a 401 (auth gate) instead of a network error, then run a real parse from the app's Paste Payment dialog.
3. No changes to `supabase/config.toml` needed (default `verify_jwt = false` is already correct; the function validates the user's JWT in code).

## Technical details

- Deploy tool: `supabase--deploy_edge_functions` covering the 7 functions.
- Required secrets already referenced by the code: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `LOVABLE_API_KEY` (Lovable AI) — confirmed present for Cloud functions; will re-check before deploy.
- Verification only reads/parses; no payments are posted and no ledger state changes.
