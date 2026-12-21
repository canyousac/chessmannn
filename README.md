# ChessManager

ChessManager manages chess tournaments, events, player registrations, pairings, standings, playoffs, payments, and live results.

## Run locally

```sh
bun install
bun run dev
```

The app uses the existing external Supabase project. For local work, put the public values in an ignored `.env.local`; `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are browser-safe, while server-only credentials belong in the host's encrypted environment settings. See `.env.example` and `docs/deployment-setup.md` for the variable names.

## Checks

```sh
bun run lint
bun run typecheck
bunx vitest run --maxWorkers=2
bun run build
```

The production build runs TypeScript validation after Vite generates the route tree.

## Deploy to Vercel

Import the GitHub repository into Vercel. `vercel.json` selects Bun and runs ESLint plus the production build with the Vercel Nitro target. Add the values from `.env.example` in **Project Settings → Environment Variables**; never commit the uploaded environment file or put private values in `VITE_` variables.

The app and its existing users remain on the current external Supabase project. Do not apply the archived SQL migrations unless you have first confirmed the existing database's migration state. If the production domain changes, update Supabase Auth redirect URLs and the callback/webhook URLs in the existing payment, messaging, and Lichess provider dashboards.

Protected scheduling endpoints are included, but no Vercel cron job is configured. Minute-level round automation requires an external scheduler; see `docs/round-auto-start.md`.
