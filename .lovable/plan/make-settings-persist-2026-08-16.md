# Make Settings persist

Right now everything on the Settings page (loan products, organization, fees & penalties, SMS templates and toggles) lives only in the browser's memory. Saving updates the screen, but nothing is stored, so a refresh restores the hardcoded defaults.

## What will change

- Loan products, organization details, fees & penalties, and SMS notification templates/toggles get stored in the database.
- Settings load from the database on page open and show a brief loading state.
- Saving in any dialog writes to the database, then reloads the saved values; the product on/off switches save immediately too.
- Errors on save show a clear message instead of a false success toast.
- First load seeds the current defaults so nothing looks empty.

## Access rules

- Anyone signed in as staff can view settings (the app reads product names, fees and templates in other screens).
- Only admins and back office can change them.

## Technical notes

Two tables:

- `loan_products` — name, interest_rate, repayment_type, enabled, sort_order, timestamps, with an updated_at trigger.
- `app_settings` — key/value (`organization`, `fees`, `sms_templates`, `sms_toggles`) stored as JSON, timestamps, updated_at trigger.

Both get GRANTs (`authenticated`, `service_role`), RLS enabled, select for authenticated, and insert/update/delete gated by `has_role(auth.uid(),'admin')` or `back_office`. `loan_products` also allows delete for those roles so removing a product in the dialog sticks. Defaults are seeded in the same step.

Front-end: a `useAppSettings` hook (or small settings module) wrapping the reads/writes; `Settings.tsx` swaps its `useState` defaults for fetched data; `LoanProductsDialog` save performs an upsert of remaining rows plus deletion of removed ones. No changes to loan calculation logic — screens that currently hardcode fees stay as they are unless you want them wired to these values next.
