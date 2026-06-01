
# Non-functional UI audit

I went through every page and shared layout component. Here is what is currently dead (renders but does nothing real) and what I propose to do about each one.

## Pages that are entirely or mostly fake

### 1. `LoanDetail.tsx` — **fully mocked**
- Reads from a hardcoded `mockLoans` object (only 3 fake IDs: `L-2024-0156/0157/0158`).
- Real loans (from the `loans` / `loan_applications` tables) all resolve to "Loan Not Found".
- Buttons in the right sidebar do nothing: **Record Payment**, **Send Reminder**, **Print Statement**, **View Client Profile** (link only works for mock client IDs).
- **Fix:** rewrite to fetch the loan by `id` from `loans` (fallback to `loan_applications`), render real data, and wire the action buttons (Record Payment → opens posting dialog against this loan; Send Reminder → SMS edge function; Print Statement → window.print of a statement view).

### 2. `Reports.tsx` — **fully fake**
- The report cards (Portfolio Summary, PAR, Collections, Officer Performance, etc.) are static; the **Export** buttons have no `onClick`.
- The "Recent Audit Log" list is hardcoded sample text.
- **View full audit log →** button has no handler.
- **Fix:** either (a) hide the page behind a "Coming soon" state until report generation exists, or (b) wire each Export to a real query + CSV download and replace the audit log with rows from a real `audit_log` table. Recommend (a) for today, (b) as follow-up.

## Specific dead buttons inside otherwise-working pages

### 3. `ClientDetail.tsx`
- **Edit Client** (top right) — no handler.
- Sidebar Quick Actions: **Create New Loan**, **Send SMS**, **Print Statement** — no handlers.
- **Fix:** wire Edit Client to an edit dialog (reuse AddClientDialog in edit mode); Create New Loan → navigate to `/applications?clientId=…`; Send SMS → SMS dialog; Print Statement → print view. Drop any we don't want to ship today.

### 4. `Header.tsx`
- The **Bell** notification button has no handler and the red dot is decorative.
- The "Live" pill is also decorative.
- **Fix:** either hide the bell until notifications exist, or have it open an empty "No notifications" popover.

### 5. `Sidebar.tsx` — bottom user card
- Hardcoded **"James Mwangi — Field Officer"** with initials "JM" regardless of who is logged in.
- The little **Bell** icon inside the card is also a no-op.
- **Fix:** read the signed-in user from `supabase.auth` + `profiles` + `user_roles`, render real name/role/initials, and remove the dead bell (or merge with header notifications).

### 6. `Loans.tsx`
- The page itself works, but `LoanCard` links to `/loans/:id` which lands on the mocked LoanDetail (see #1).
- The data source is `loan_applications`, not the new `loans` ledger table — so disbursed loans don't show outstanding/paid figures (`paidAmount` is hardcoded to 0).
- **Fix:** switch the query to join `loans` for active records and compute real progress.

## Smaller / cosmetic-only items

- **Header search bar** (`Header.tsx`) — visible on desktop, accepts typing, does nothing. Either wire it to a global search or hide it for now.
- **Ledger.tsx** "Date range" and "Entry type" selects appear functional in markup — I haven't deep-audited filtering logic yet; flag for later verification.
- **MobileNav** "More" tab routes to `/settings` but doesn't open a true "more" menu (no Ledger / Suspense / Reports access on mobile). Worth adding a proper drawer.

## Proposed scope for this pass

To keep this tight, I suggest we fix in this order, stopping wherever you say:

1. **Sidebar user card** — show the real logged-in user (quick win, fixes the same "James Mwangi" bug from earlier).
2. **LoanDetail rewrite** — real data + working Record Payment / Send Reminder / Print Statement.
3. **ClientDetail action buttons** — Edit Client, Create New Loan, Send SMS, Print Statement.
4. **Reports page** — replace fake export buttons with either a "Coming soon" empty state or a working CSV export for Portfolio Summary as a starting point.
5. **Header bell + search** — hide or wire up.
6. **MobileNav "More"** — open a drawer with the missing routes.

Tell me which of 1–6 you want included and I'll build them.
