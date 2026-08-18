# Let back office assign clients to field officers

## What's happening now

The assignment UI (on the client detail page and in the Add Client dialog) is already shown to both admins and back office, and the database already allows back office to update client records. The missing piece is the list of field officers: it comes from the `manage-users` function, which rejects every request from non-admins. So a back office user opens the assignment dropdown and sees nothing to pick.

## The fix

1. Add a narrow, read-only action to the user management function — `list_field_officers` — that admins *and* back office can call. It returns only field officers, and only their id, name and email. No passwords, no role changes, no other users.
2. Keep every other action (create, update role, delete, full list) admin-only, exactly as today.
3. Point the three places that only need officer names at this new action when the caller is back office:
   - Client detail page (assignment dropdown)
   - Add Client dialog (assign at registration)
   - Clients list page (officer filter and officer name column)
   Admin behaviour is unchanged.

## Result

A back office user can assign or reassign a client to a field officer from the client detail page, and pick an officer when registering a new client — without gaining any ability to create, edit or delete users.

## Technical notes

- `supabase/functions/manage-users/index.ts`: add `list_field_officers` branch permitted when the caller has `admin` or `back_office`; it reads `user_roles` for `field_officer`, joins names from `profiles`/auth metadata, and returns a trimmed payload. The existing admin-only guard stays in front of all other actions.
- `src/pages/ClientDetail.tsx`, `src/components/clients/AddClientDialog.tsx`, `src/pages/Clients.tsx`: switch their `action: "list"` calls to `list_field_officers` (works for admin too, so no role branching needed) and drop the client-side `role === "field_officer"` filter.
- No schema or RLS change: the `clients` update policy already covers `admin` and `back_office`.
