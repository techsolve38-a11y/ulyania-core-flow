
# Get the loan management system production-ready today

## Phase 1 — Reset the database

Wipe all operational and user data so we start clean.

- Delete every row from: `transactions`, `expenses`, `loan_applications`, `clients`, `profiles`, `user_roles`.
- Delete every auth user via the `manage-users` edge function (admin loop) so no orphan auth records remain.
- Reset the `client_code_seq` sequence so the first new client is `C-2026-0001`.
- After the wipe, the `manage-users` bootstrap path will let you re-create `techsolve38@gmail.com` as the first admin on next login attempt.

## Phase 2 — Schema additions for auto-matching

Add the columns and tables the matching engine needs. No data backfill required since the DB is empty.

- `clients`: add `mpesa_phone text` (optional, normalized) and an index on `phone`/`mpesa_phone` for fast lookup.
- `transactions`: add
  - `client_id uuid` (nullable) — matched client
  - `loan_id uuid` (nullable) — matched loan
  - `match_status text` default `'unmatched'` — one of `unmatched | auto_matched | manual_matched | suspense | posted`
  - `match_confidence numeric` (0–1)
  - `match_reason text` — short explanation ("phone +254… matched C-2026-0007")
  - `allocation jsonb` — `{ penalty, interest, principal }` once posted
  - `posted_at timestamptz`, `posted_by uuid`
- New `loans` table (the active loan ledger, separate from `loan_applications`):
  - `id`, `client_id`, `loan_application_id`, `principal`, `interest_amount`, `processing_fee`, `total_due`, `outstanding_principal`, `outstanding_interest`, `outstanding_penalty`, `disbursed_at`, `due_date`, `status` (`active|overdue|closed|written_off|restructured`).
- New `suspense_entries` table — view layer over transactions in `match_status = 'suspense'` with admin notes and suggested matches.
- RLS + GRANTs on every new table (back_office + admin write, all authenticated read).

## Phase 3 — Matching engine (shared library)

A single Deno module `supabase/functions/_shared/matcher.ts` used by both the import function and the scheduled sweep.

Matching pipeline for one credit transaction:
1. **Normalize description**: uppercase, strip punctuation, extract phone numbers (`+254…`, `07…`, `01…`) and candidate name tokens.
2. **Phone match**: look up `clients` where normalized `phone` or `mpesa_phone` equals the extracted phone. Confidence `0.95`.
3. **Name match**: if no phone hit, fuzzy match (trigram / Levenshtein ≤ 2 on full name tokens) against active-loan clients. Confidence `0.7` when one strong hit, `0.4` when multiple candidates.
4. **Resolve loan**: from matched client, pick the single active/overdue loan; if multiple, pick oldest overdue, else lowest confidence and send to suspense.
5. **Allocate** outstanding amount strictly Penalty → Interest → Principal, capping at each bucket's outstanding, carrying the remainder forward. Result stored in `allocation` jsonb but **not yet applied** to loan balances — admin posts.
6. **Status routing**:
   - confidence ≥ 0.9 → `auto_matched` (visible in a "to confirm" list)
   - 0.5 ≤ confidence < 0.9 → `suspense` with top 3 suggestions
   - < 0.5 or no candidates → `suspense` no-suggestion
7. **Debit transactions** (disbursements/expenses) are skipped by the matcher.

## Phase 4 — Auto-marking triggers

- **On import**: extend `import-transactions` to call the matcher for each inserted credit row before returning. Stats returned: total, auto, suspense.
- **Scheduled sweep**: new edge function `automatch-sweep`. Scheduled every 10 minutes via `pg_cron` + `pg_net` (insert tool, not migration, because URL+anon key are project-specific). Processes any `transactions` row with `match_status = 'unmatched'` (covers manual entries and re-tries after a new client is registered).

## Phase 5 — UI for review & posting

- **Suspense queue page** (`/suspense` or tab inside Ledger): list of `suspense` transactions with date, amount, raw description, top 3 suggested clients, "Match to client…" picker, and "Post" button.
- **Allocation override**: on post, show pre-filled P/I/P split with editable inputs; on save, update `allocation`, write debit-side entries against the loan's outstanding buckets, mark transaction `posted`, close loan if outstanding hits zero.
- **Auto-matched confirmation banner** on Ledger: "12 transactions auto-matched — review & post" linking into the queue.

## Phase 6 — Sanity checks before handing it over

- Import a small synthetic M-Pesa CSV → confirm phone matches resolve, name fuzzy works, unknowns go to suspense.
- Manually insert one ledger row via UI → confirm sweep picks it up within 10 min (verifiable by running the function directly).
- Post one allocation → confirm loan outstanding decrements correctly across all three buckets and closes when fully repaid.

## Technical notes

- The matcher is pure and synchronous-ish (one DB read for candidates, one write) — fine to run inline during import for batches up to a few hundred rows.
- Fuzzy name matching: use Postgres `pg_trgm` extension (enable in migration) and `similarity()` for cheap server-side scoring rather than shipping a JS fuzzy lib.
- All matcher decisions are recorded in `match_reason` so we can audit why a transaction landed in suspense.
- "Automark" never edits ledger balances on its own — it stages the allocation; an admin/back_office click is required to actually post. This preserves the financial-integrity rule that AI cannot post ledger entries autonomously.

## What I'll need from you after Phase 1

Once the wipe runs and the schema migration is approved, I'll need you to log in once with `techsolve38@gmail.com` so the bootstrap re-creates your admin role. Everything after that I can drive from the migration + code changes.
