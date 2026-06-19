## Goal

Add an AI-powered "Paste Payment SMS" tool. Admin or Back Office pastes the raw notification (M-Pesa, bank SMS, etc.), the system parses it, finds the client and loan, and shows a pre-filled confirmation dialog. The user clicks **Post** to apply it — nothing happens automatically without confirmation.

## User flow

1. From Dashboard or Suspense page → click **Paste Payment SMS**.
2. Dialog opens with a textarea. User pastes the SMS.
3. AI parses: amount, sender name, phone, M-Pesa code, date.
4. System matches client (phone → name fallback) and finds active loan.
5. Pre-filled `PostTransactionDialog`-style confirmation appears with client, loan, amount, and Penalty/Interest/Principal allocation (strict order, as today).
6. User reviews, edits if needed, clicks **Post** → transaction row inserted + loan balances updated, exactly like the existing manual post path.

If the AI can't parse, or no client/loan match found, show the parsed fields anyway and let the user pick client/loan manually (reuses existing pickers).

## Where it lives

- **Dashboard** (`src/pages/Dashboard.tsx`) — prominent button near the top metrics.
- **Suspense** (`src/pages/Suspense.tsx`) — secondary action in the page header.

Both open the same `PastePaymentDialog` component.

## Access control

Visible only to **admin** and **back_office** (matches `can_modify_transactions`). Field officers don't see the button. The edge function also checks the caller's role.

## Technical design

### New edge function: `supabase/functions/parse-payment-sms/index.ts`

- Verifies caller is admin or back_office (JWT + `user_roles` lookup with service role).
- Accepts `{ text: string }` (validated with zod, 10–2000 chars).
- Calls Lovable AI (`google/gemini-3-flash-preview`) with a strict JSON schema via the AI SDK `Output.object`:
  ```
  { amount: number, phone: string|null, sender_name: string|null,
    mpesa_code: string|null, transaction_date: string|null,
    raw_summary: string }
  ```
- After parsing, reuses the existing matcher logic (`supabase/functions/_shared/matcher.ts`) to:
  - normalize phone, find clients by phone, fall back to fuzzy name match via `match_clients_by_name` RPC,
  - find active/overdue loan(s) for the matched client,
  - compute the strict Penalty → Interest → Principal allocation.
- Returns `{ parsed, candidates: { client_id, client_name, loan_id, outstanding, allocation }[] }`. No DB writes.

### New component: `src/components/payments/PastePaymentDialog.tsx`

- Textarea + **Parse** button → calls the edge function via `supabase.functions.invoke`.
- Renders parsed summary chips (amount, phone, code).
- If exactly one candidate: pre-selects client + loan and shows the same allocation editor as `PostTransactionDialog`.
- If multiple/no candidates: shows client + loan pickers (same `Select` lists used today).
- **Post** button: inserts a row into `transactions` with `match_status='posted'`, `posted_by`, `posted_at`, `allocation`, and updates `loans.outstanding_*` and `status` — identical to the existing `PostTransactionDialog.handlePost` logic. We extract that posting logic into a shared helper `src/lib/postPayment.ts` and reuse it from both dialogs.

### Trigger buttons

- Dashboard: header action button, gated by role via `useCurrentUser`.
- Suspense: header action button, same gating.

## What this does NOT change

- No DB schema changes.
- No changes to the auto-match/suspense ingestion path (`import-transactions`, `automatch-sweep`).
- No auto-posting — every payment requires explicit confirmation.
- No edits to `loan_applications`, ledger immutability rules, or existing reversal flow.

## Verification

1. Paste a real M-Pesa "Confirmed. KShs X received from JOHN DOE 0712… on …" SMS → parsed fields populate, matching client + active loan pre-selected, allocation pre-filled with Penalty/Interest/Principal split.
2. Click Post → new row appears in transactions list, loan outstanding decreases by the allocated amounts, dashboard metrics refresh.
3. Paste ambiguous text (no phone, common name) → dialog shows parsed fields and asks user to pick client/loan; posting still works.
4. Field officer account: button is hidden; calling the edge function directly returns 403.
5. Paste garbage text → AI returns null amount; dialog surfaces a clear "Could not parse" error and keeps the textarea editable.
