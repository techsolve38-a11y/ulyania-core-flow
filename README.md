# Ulyania Core Finance

Ulyania Core Finance is a web-based microfinance Loan Management System (LMS) for managing clients, loan applications, loans, repayments, transactions, and related financial operations.

## Technology Stack

* React
* TypeScript
* Vite
* Supabase
* shadcn/ui
* Tailwind CSS

## Development

### Requirements

* Node.js
* npm

### Setup

Clone the repository:

```bash
git clone https://github.com/techsolve38-a11y/ulyania-core-flow.git
```

Enter the project directory:

```bash
cd ulyania-core-flow
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

## GitHub Codespaces

The project can also be developed using GitHub Codespaces.

1. Open the repository on GitHub.
2. Select **Code**.
3. Select **Codespaces**.
4. Create or open a Codespace.
5. Run `npm install` if dependencies are not already installed.
6. Run `npm run dev`.

## Production Build

To create a production build:

```bash
npm run build
```

The production files are generated in the `dist` directory.

## Environment Variables

The application requires the Supabase configuration to be available through Vite environment variables:

```env
VITE_SUPABASE_URL=your_supabase_url
VITE_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
```

Do not commit private keys, passwords, or other secrets to the repository.

## Database

The application uses Supabase for its database and authentication services.

Supabase-related functions and database configuration are located in:

```text
supabase/
```

## Project Structure

```text
src/
├── components/
├── integrations/
│   └── supabase/
├── pages/
├── hooks/
└── ...

supabase/
├── functions/
└── ...

public/
```

## Deployment

The application is a standard Vite/React application and can be deployed to a suitable web hosting service that supports static frontend applications.

The application is **not dependent on Lovable for development or deployment**.
See [SELF_HOSTING.md](SELF_HOSTING.md) for moving the database, functions and website to your own Supabase and Vercel/Netlify accounts.

## Payment Processing

The system contains payment-related functionality for processing and reconciling payment information.

Two features use Google Gemini, with the `AI_API_KEY` secret in Supabase:

* **Paste payment SMS** (`supabase/functions/parse-payment-sms`): reads a pasted M-Pesa or bank message. It also works with any OpenAI-compatible API if you set `AI_API_URL` and `AI_MODEL`.
* **AI statement import** (Import Data page, `supabase/functions/parse-statement`): reads M-Pesa or bank statements as PDF, photo or CSV in any layout. Staff review the rows before importing. Receipt codes already in the system are flagged and can't be imported twice, and rows that don't add up with the running balance are highlighted. Imported rows go through the normal matcher and still have to be posted from Reconciliation.

When a Gemini model is busy, both features fall back to the other models listed in `supabase/functions/_shared/ai.ts`.

## License

Proprietary software for Ulyania Investments Ltd.
