# Fix: deleted users reappear after refresh

## Root cause

`supabase/functions/manage-users/index.ts` (`action: "delete"`) only deletes the `auth.users` row. The user list in `UsersDialog` is fetched from `public.profiles` (joined with `public.user_roles`), and neither table has an `ON DELETE CASCADE` from `auth.users`. So:

- Auth user is gone ✅
- `profiles` row remains ❌ → shows up in the list again on refresh
- `user_roles` row remains ❌ → orphaned role grant (security issue)

## Fix

Update the `delete` branch in `supabase/functions/manage-users/index.ts` to remove the dependent rows explicitly, in this order, using the service-role client (bypasses RLS):

1. `supabase.from("user_roles").delete().eq("user_id", user_id)`
2. `supabase.from("profiles").delete().eq("user_id", user_id)`
3. `supabase.auth.admin.deleteUser(user_id)` (last, so a failure here still leaves auth intact to retry)

Surface any error from these calls in the JSON response instead of swallowing it, so the dialog shows a real toast on failure.

No schema migration, no frontend changes. `UsersDialog.removeUser` already calls `onUsersChanged()` which refetches — once the profile row is gone, the user will disappear from the list.

## Out of scope

- Adding FK cascades from `auth.users` (we avoid touching the `auth` schema).
- Cleaning up historical orphaned `profiles` / `user_roles` rows from prior failed deletes — can be done as a one-off if you confirm you want it.
