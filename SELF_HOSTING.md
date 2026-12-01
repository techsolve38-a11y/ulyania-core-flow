# Running Ulyania Core Finance without Lovable

The app has three parts. Each must run on accounts **you** own:

| Part | Was | Move to |
|---|---|---|
| Website (React frontend) | `*.lovable.app` hosting | Vercel or Netlify (free tier is fine) |
| Database, logins, file storage, edge functions | Supabase project `inrpmwuwrivoytvdyocx` (Lovable Cloud) | Your own Supabase project |
| AI payment-SMS parsing | Lovable AI gateway | Your own Google Gemini (or OpenAI) API key |

The code no longer calls any Lovable service. What remains is moving the
data and pointing the app at your own accounts.

> **First, check who owns the database.** Log in at https://supabase.com/dashboard.
> If you can see project `inrpmwuwrivoytvdyocx`, you already own it — skip
> steps 1–3 and go to step 4. If you can't see it, it is Lovable Cloud and
> you need steps 1–3.

---

## 1. Create your own Supabase project

1. Sign up at https://supabase.com and create a new project. Pick a region
   close to your users (e.g. `eu-central-1` or similar for East Africa).
2. Save the database password somewhere safe.
3. From **Project Settings → API**, note the **Project URL**, the **anon /
   publishable key** and the **project ref** (the id in the URL).

## 2. Create the database structure

Install the Supabase CLI (https://supabase.com/docs/guides/cli), then from
the repository folder:

```bash
supabase login
```

```bash
supabase link --project-ref YOUR_NEW_PROJECT_REF
```

```bash
supabase db push
```

This runs every file in `supabase/migrations/` and creates all tables,
policies, triggers and the `loan-documents` storage bucket.

Then update `project_id` in `supabase/config.toml` to your new project ref.

## 3. Copy your data across

Do this **while the old system is still reachable**. Ask Lovable support
for an export if it is not.

**Best option — full database dump (keeps user logins and passwords).**
If you can get a Postgres connection string for the old database (from
Lovable: Cloud → Database, or from Lovable support):

```bash
pg_dump "OLD_CONNECTION_STRING" --data-only --schema=public --schema=auth --schema=storage -f ulyania-data.sql
```

```bash
psql "NEW_CONNECTION_STRING" -f ulyania-data.sql
```

The new connection string is in Supabase → **Connect** (use the
"Session pooler" URI).

**Fallback — CSV export.** If you can only export tables as CSV from
Lovable's Cloud → Database view:

1. Re-create staff accounts first in the new project (Supabase →
   Authentication → Add user). Staff will need to set new passwords.
   Twelve tables reference user IDs, so `profiles`, `user_roles` and the
   `created_by`/`approved_by` style columns must be updated to the new user
   IDs before import.
2. Import CSVs in Supabase's Table Editor in this order: `app_settings`,
   `loan_products`, `clients`, `loan_applications`, `loans`, `transactions`,
   `expenses`, then the remaining tables.

**Uploaded documents.** Download the files in the `loan-documents` bucket
and upload them to the same paths in the new project (Storage →
loan-documents). The `pg_dump` above copies the file records but not the
files themselves.

## 4. Set the server secrets and deploy the functions

```bash
supabase secrets set AI_API_KEY=your_gemini_key TUMA_API_KEY=... TUMA_EMAIL=... TUMA_CALLBACK_SECRET=...
```

```bash
supabase functions deploy
```

- `AI_API_KEY`: get a free key at https://aistudio.google.com/apikey.
  To use OpenAI instead, also set
  `AI_API_URL=https://api.openai.com/v1/chat/completions` and
  `AI_MODEL=gpt-4o-mini`. (The statement import always uses Gemini.)
- The `TUMA_*` values are the ones from your Tuma account. Copy them from
  the old project's secrets, or get them again from Tuma.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are
  provided automatically by Supabase. Don't set them.

**Update the Tuma webhook / callback URL** in your Tuma dashboard to:
`https://YOUR_NEW_PROJECT_REF.supabase.co/functions/v1/tuma-webhook`

## 5. Host the website

**Vercel** (or Netlify, which works the same way):

1. Sign up at https://vercel.com with your GitHub account.
2. **Add New → Project** → import `ulyania-core-flow`. The build settings
   are picked up from `vercel.json` (Netlify: `netlify.toml`).
3. Under **Environment Variables**, add the values from step 1:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
   - `VITE_SUPABASE_PROJECT_ID`
4. Deploy. Every push to `main` redeploys automatically.
5. Optional: add your own domain under **Settings → Domains**.

### Alternative: AWS Amplify Hosting

1. In the AWS console, open **Amplify → Create new app → GitHub**, pick
   `ulyania-core-flow` and the `independent-hosting` branch. The build
   settings come from `amplify.yml`.
2. Under **Advanced settings → Environment variables**, add
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and
   `VITE_SUPABASE_PROJECT_ID` (same values as in `.env`).
3. After the first deploy, open **Hosting → Rewrites and redirects → Manage**
   and add this rule so page links like `/clients/C-2026-0018` work when opened
   directly or refreshed:
   - Source: `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webmanifest)$)([^.]+$)/>`
   - Target: `/index.html`
   - Type: `200 (Rewrite)`
4. Add the Amplify address (e.g. `https://independent-hosting.xxxx.amplifyapp.com`)
   in Supabase under **Authentication → URL Configuration** (Site URL and
   Redirect URLs), so login and password-reset links work.

In Supabase → **Authentication → URL Configuration**, set the **Site URL**
to your new website address so login and password-reset links work.

Also update the committed `.env` file with the new values, for local
development. See `.env.example`.

## 6. Cut the cord

- In Lovable, disconnect the GitHub integration, so Lovable's bot stops
  pushing commits to this repository.
- Once you've checked that everything works on the new setup, stop using
  the old `*.lovable.app` link and tell staff the new address.

## Checklist

- [ ] Own Supabase project created, `supabase db push` done
- [ ] Data and user accounts copied, spot-checked (clients, loans, balances)
- [ ] Document files copied
- [ ] Secrets set, `supabase functions deploy` done
- [ ] Tuma callback URL updated
- [ ] Website deployed on Vercel/Netlify with the 3 env variables
- [ ] Supabase Site URL updated
- [ ] Test: log in, view a loan, record a payment, paste an M-Pesa SMS
- [ ] Lovable GitHub integration disconnected
