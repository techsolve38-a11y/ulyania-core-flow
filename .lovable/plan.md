
## Goal
Let admins/back office assign each client to a specific field officer, and scope what field officers see to only their assigned clients (and the loans/applications tied to them).

## Database
New migration:
- Add `assigned_officer_id uuid` to `public.clients` (nullable, no FK to auth.users per project rules).
- Index on `clients(assigned_officer_id)`.
- New security-definer helper `public.is_assigned_officer(_user_id uuid, _client_id uuid)` returning boolean.
- Update RLS on `clients`:
  - SELECT: admin/back_office see all; field_officer sees only rows where `assigned_officer_id = auth.uid()`.
  - UPDATE: admin/back_office only (field officers cannot reassign themselves).
- Update RLS on `loans` and `loan_applications` SELECT: admin/back_office see all; field_officer sees only rows whose `client_id` belongs to a client assigned to them (via helper).
- Leave ledger/transactions RLS unchanged (field officers already blocked from ledgers per Core rules).

## Backend / Edge functions
No edge function changes required. `manage-users` already lists users — we'll reuse it to populate the field-officer dropdown.

## Frontend

1. **AddClientDialog** (`src/components/clients/AddClientDialog.tsx`)
   - Add an "Assigned Field Officer" select (loads field officers via `manage-users`), visible to admin/back_office only.
   - Save `assigned_officer_id` on insert.

2. **ClientDetail** (`src/pages/ClientDetail.tsx`)
   - Show the assigned officer.
   - For admin/back_office: inline "Reassign" select that updates `assigned_officer_id`.

3. **Clients list** (`src/pages/Clients.tsx`)
   - Show assigned officer name on each `ClientCard`.
   - Admin/back_office: add a filter dropdown "Officer: All / <name> / Unassigned".
   - Field officers automatically see only their clients via RLS — no client-side filter needed.

4. **ClientCard** (`src/components/clients/ClientCard.tsx`)
   - Small "Officer: <name>" line under client meta.

5. **useCurrentUser** — already exposes role; reuse to gate the assign UI.

## Out of scope
- Bulk reassignment tool (can add later if needed).
- Notifying officers by SMS on assignment (can wire into existing SMS system later).
- Reassigning historical loans — visibility follows the client's current officer, which is the simplest model.

## Files touched
- `supabase/migrations/<new>.sql` (schema + RLS + helper)
- `src/components/clients/AddClientDialog.tsx`
- `src/components/clients/ClientCard.tsx`
- `src/pages/Clients.tsx`
- `src/pages/ClientDetail.tsx`
