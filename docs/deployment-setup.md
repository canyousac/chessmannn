# Deployment setup

## Keep the existing Supabase project

ChessManager continues using the external Supabase project configured by the owner. This migration does not enable Lovable Cloud, move user accounts, import records, or execute SQL migrations. The archive's `db/migrations/` directory is retained as history; check the live database before applying any migration manually.

The uploaded environment file is installed in the ignored `.env.local` for this sandbox, and is not included in the repository. `.env.example` lists the variable names only. Add the same actual values in Vercel **Project Settings → Environment Variables** before deploying:

- Browser-safe Supabase values: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_SUPABASE_PROJECT_ID`.
- Server-side Supabase values: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PROJECT_ID`, and `SUPABASE_SERVICE_ROLE_KEY`.
- Existing provider settings: Cashfree, PayU, WhatsApp, Lichess, OpenRouter/Groq, Resend, and encrypted-result variables shown in `.env.example`.

Keep service-role, payment, messaging, AI, email, scheduler, and encryption values server-only. Never prefix private values with `VITE_` or commit them to GitHub.

## Vercel build

`vercel.json` uses `bun install` and runs ESLint before `NITRO_PRESET=vercel bun run build`. The `build` script runs the production Vite build and then TypeScript validation. Vercel supplies `VERCEL_URL` and `VERCEL_PROJECT_PRODUCTION_URL` automatically.

The GitHub workflow separately checks ESLint without warnings, TypeScript, and a production build with the Vercel target. GitHub and Vercel deployment account access is not included in the uploaded archive; the workflow prepares the repository but does not create a deployment.

## Provider callbacks and scheduling

If the production domain differs from the current domain, update the existing Supabase Auth redirect allowlist and the Cashfree, PayU, WhatsApp, and Lichess callback/webhook URLs. Keep their existing provider accounts and credentials.

The app includes protected endpoints for round completion, PayU reconciliation, and online-result synchronization, but the archive intentionally configures no Vercel cron job. Minute-level round automation needs an external scheduler and the same server-only `CRON_SECRET`; Vercel Hobby's daily cron schedule is not sufficient. See `docs/round-auto-start.md` and `docs/CHESSMANAGER_PHASE_8_RESULT_SYNC.md`.