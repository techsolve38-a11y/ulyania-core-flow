## Tidy up role handling + add `user` (client) role

Two small, related changes.

### 1. Tidy the role fallback that triggered the RLS error

The previous "no role = treat as user" UI fallback in `useCurrentUser` and `LoanDetail` is what let an unassigned account try to disburse and hit `row violates row-level security policy`. Now that you have an admin row, we lock the contract down end-to-end:

- `src/hooks/useCurrentUser.ts` — when a user has no row in `user_roles`, return `role: null` (instead of the synthetic `"user"`). Label becomes `"No role assigned"`.
- `src/pages/LoanDetail.tsx` — confirm `canModify` only allows `admin` / `back_office` (already changed last turn; just verifying the file is clean and removing any stale comments).
- `src/components/settings/UsersDialog.tsx` — add `Client (user)` to the role dropdowns so admins can assign the new role from the UI.
- `supabase/functions/manage-users/index.ts` — accept the new role value when creating / updating users (it's pass-through, but we add it to the allow-list label map).

No new RLS policies are loosened. Field Officers / Clients still cannot post to ledgers — `can_modify_transactions` keeps gating `loans`, `transactions`, `expenses`, `suspense_notes`.

### 2. Add the `user` role to the `app_role` enum

`field_officer` already exists in the enum (and in the RBAC memory), so the only new value is `user` — the client-facing role for the customer UI you'll build later.

Migration:

```sql
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'user';
```

That's it. No table changes, no policy changes. Existing security-definer functions (`has_role`, `can_access_clients`, `can_modify_transactions`, `can_view_transactions`) keep working — `user` simply won't satisfy `can_modify_transactions` or `can_access_clients`, which is the correct behaviour for a client account.

When you later build the client portal, we'll add narrowly-scoped RLS policies like:

```sql
-- Example for later, not part of this change
CREATE POLICY "Clients view own loans"
ON public.loans FOR SELECT TO authenticated
USING (has_role(auth.uid(), 'user') AND client_id = (
  SELECT id FROM clients WHERE created_by = auth.uid()  -- or a profile→client link
));
```

### Files touched

- `supabase/migrations/<new>.sql` — `ALTER TYPE app_role ADD VALUE 'user'`
- `src/hooks/useCurrentUser.ts` — drop synthetic `"user"` fallback, return `null` role
- `src/components/settings/UsersDialog.tsx` — add `Client` option to both role selects
- `src/pages/LoanDetail.tsx` — verify cleanup (no behavioural change beyond last turn)
- `supabase/functions/manage-users/index.ts` — extend role label/allow-list

### Out of scope

- Building the client-facing UI (you said that comes later).
- Linking a `clients` row to an `auth.users` row — needed before client RLS can be written, but separate work.
- Changing the `field_officer` role; it already exists.

Approve and I'll switch to build mode.