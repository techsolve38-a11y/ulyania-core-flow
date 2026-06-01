# Field Officer "Record Cash Collection" — Pending Approval Flow

Give field officers a restricted form to log cash repayments collected in the field. Each entry creates a **pending** transaction that back-office must review and post before it touches the loan ledger.

## Behavior

- Field officer opens **"Record Cash Collection"** (new button on their dashboard + on a client's profile + in mobile More drawer).
- They pick a **client** (search by name/code/phone), optionally pick one of that client's **active loans**, enter **amount**, **collection date** (defaults to now), and a short **note** (e.g. "paid at shop, no receipt").
- On submit → a row is written to `transactions` with `match_status = 'pending_approval'`, `credit = amount`, `created_by = officer`, `client_id` and `loan_id` pre-filled. **Loan balances are NOT touched yet.**
- The row appears in **Transaction Review** under a new **"Pending field collections"** tab for back-office.
- Back-office opens it in the existing `PostTransactionDialog`, confirms/adjusts the P→I→P split, and posts. Only then do `loans` balances update.
- Back-office can also **reject** with a reason → status flips to `rejected`, officer sees it in their own "My collections" list, balances untouched.

## RBAC

- Field officers: can INSERT into `transactions` ONLY when `match_status = 'pending_approval'` AND `created_by = auth.uid()`. Still cannot UPDATE or post.
- Field officers: can SELECT their own pending/rejected rows so they can see status.
- Back-office/admin: unchanged — they're the only ones who can move a row out of `pending_approval` via the existing post flow (or to `rejected`).

## Technical changes

### 1. Migration
- Allow `pending_approval` and `rejected` as valid `match_status` values (currently free text — add a CHECK or just document; no schema change strictly needed since it's `text`).
- New RLS policy on `transactions`:
  - `INSERT` for field officers when `match_status = 'pending_approval' AND created_by = auth.uid() AND credit > 0`.
  - Existing admin/back_office INSERT/UPDATE policies stay.
- Optional: new column `rejection_reason text` on `transactions`, plus `reviewed_at`, `reviewed_by` for audit.

### 2. New component `src/components/collections/RecordCashCollectionDialog.tsx`
- Client picker (reuses pattern from `PostTransactionDialog`).
- Optional loan picker scoped to that client's active loans.
- Amount, date, note fields.
- Inserts the pending transaction.

### 3. Entry points
- **Field Officer Dashboard** — primary "Record Cash Collection" CTA.
- **Client Detail** — replace the existing "Send SMS" toast slot, or add alongside.
- **MobileNav drawer** — add "Record Collection" link.

### 4. Transaction Review (`src/pages/Suspense.tsx`)
- Add a third tab: **"Pending field collections"** filtering `match_status = 'pending_approval'`.
- Each card shows: officer name, client, amount, date, note.
- Two actions: **Approve & Post** (opens existing `PostTransactionDialog` pre-filled, dialog updates `match_status` to `posted` on success) and **Reject** (prompt for reason, sets `rejected`).

### 5. "My collections" mini-page or section
- New `src/pages/MyCollections.tsx` (field-officer scoped) listing their own submissions with status badges so they know what's been approved/rejected.
- Linked from field officer dashboard.

### 6. Auto-matcher untouched
- `automatch-sweep` and `import-transactions` continue to operate only on `unmatched` rows; they ignore `pending_approval` so officer entries don't get double-handled.

## Out of scope for this pass

- SMS receipt to client on approval (separate decision pending).
- Receipt number generation (separate decision pending).
- Live M-Pesa Daraja callback (separate decision pending).

Tell me to proceed and I'll build it.
