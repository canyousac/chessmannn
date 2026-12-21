# ChessManager deployment reliability audit

## Status and exact cause

The exact cause of the reported one-second production flash is **not established**. No affected Vercel request logs, HAR, deployment IDs or two-deployment staging access were available. The accessible server log tool returned no published incident logs. Do not treat the local regression fixes as proof that production is resolved.

The exact phrase “This page is not loading” does not occur in current application source. Current failure screens say “This page didn't load”: the React root error view (`src/components/errors/RootErrorView.tsx`) and dependency-free SSR fallback (`src/lib/error-page.ts`). A production capture must distinguish a rendered React error boundary from an HTTP 500 HTML response.

**Confirmed defects from source:** global chunk recovery was installed in both `src/router.tsx` and `src/routes/__root.tsx`, with separate storage keys and cooldowns. Both could request reloads for the same preload failure. The root handler re-armed after ten seconds. Preload failures were suppressed even when recovery refused. Storage reads could throw, automatic refreshes did not protect input, and a rejected SSR bootstrap promise remained cached. These are verified code defects, not attribution of the observed production incident.

## Changes

- `src/lib/errors/stale-chunk.ts`: one guard per browser entry artifact and tab, guarded storage, offline/edited-input checks, listener cleanup/idempotence, no time-based rearming; only suppress preload rejection when recovery starts.
- `src/routes/__root.tsx`: remove competing recovery listeners; preserve authentication invalidation and layout.
- `src/router.tsx`: retain the single listener owner, clean up on HMR, preserve SSR React Query hydration integration and existing cache durations, apply permission-aware bounded read retries.
- `src/lib/errors/query-retry.ts`: one query retry; exclude authentication/permission, invalid input and common integrity errors. Mutations unchanged.
- `src/components/errors/RootErrorView.tsx`: branded actual-pending screen, genuine error Retry/Home actions, explicit confirmation before discarding protected input on manual navigation/reload. No masking delay added.
- `src/lib/errors/deployment-diagnostics.ts`: allowlisted asset/recovery/route event categories and browser entry filename identifier; no URLs, tokens, error messages or session data in these new events.
- `src/lib/auth/restore-session.ts` and `src/routes/_authenticated/route.tsx`: retry a failed read once; exhausted errors remain failures, rather than being misclassified as signed-out. A successfully read missing session still follows the existing sign-in redirect.
- `src/server.ts`: clear rejected entry promise so later requests can retry bootstrap. Existing raw error logging and catastrophic-500 fallback retained.
- Tests: `tests/errors/{stale-chunk,root-error-view,query-retry,deployment-diagnostics,server-entry}.test.*`, `tests/auth/restore-session.test.ts`; corrected the existing sign-in test's incomplete SDK response fixture in `tests/auth/signin-loading.test.tsx`.
- `AGENTS.md` records the single-owner policy; `roadmap.md` records verification blockers.

## Recovery behavior and limits

Known dynamic-module/CSS failures recover with one document refresh per entry artifact per tab. Repeated failures from that artifact remain visible with manual Retry, regardless of elapsed time. Storage denial/corruption or offline state refuses automatic refresh. Input/change events in native controls and contenteditable conservatively protect the tab for its remaining lifetime, even after a save: false-positive protection is safer than silently discarding data. Values are never stored or logged by the guard.

This protects against automatic reloads, **not every possible loss of component state when a root React error unmounts a subtree**. Custom editors that do not emit native input/change, programmatic edits and mutations without input events need additional owner-level dirty/pending integration before claiming universal draft preservation. Initial entry JS failures occurring before application listeners install still require platform-level asset consistency.

The entry identifier is the filename derived from `import.meta.url`. In development it is `deployment-diagnostics.ts`; in a bundled production artifact it must be inspected to confirm the actual hashed entry identity. This is not a certified Vercel deployment ID. New diagnostic output is allowlisted; existing legacy raw error/stack reporting remains, and its complete privacy review and durable monitoring integration are not finished. `recovery_entry_loaded` means listeners initialized after refresh, not every protected route succeeded.

## Cache and asset strategy

No hosted production settings or `vercel.json` caching rules changed. `vite.config.ts` retains the custom SSR entry and external `NITRO_PRESET` forwarding; `vercel.json` retains `NITRO_PRESET=vercel bun run build`. No service-worker registration was found in the inspected source.

Desired rollout contract: hashed JS/CSS artifacts are immutable, while HTML is revalidated/not long-lived; missing JS must return a real 404 rather than HTML; old assets and compatible server-function targets must remain available through supported deployment routing. Actual generated filenames, deployed response headers, old-asset availability and Vercel retention settings remain **unverified**. Do not add a blanket catch-all immutable header or rely on refresh alone to fix mixed-deployment server functions.

Vercel Skew Protection requires verification of plan support and this TanStack/Nitro adapter's compatibility before enabling it. Documentation: https://vercel.com/docs/skew-protection and https://vercel.com/docs/build-output-api/primitives . No production configuration was changed.

## Actual verification results

- `bunx vitest run tests/errors tests/auth tests/network`: **108 tests passed, 13 files**, including denied/corrupt storage handling, once-per-entry recovery, distinct-build recovery, dirty input/offline protection, unsuppressed exhausted preload, query permission exclusions, restored/missing/failed sessions, genuine UI Retry and rejected SSR bootstrap retry.
- Project ESLint: **0 errors, 55 existing Fast Refresh warnings**; changed-source/test targeted ESLint: **0 errors, 0 warnings**. Project lint is not warning-free.
- Latest automatic build/typecheck diagnostics after the session-union typing correction: **build OK**, 2026-10-30 11:05:56 UTC. Earlier typecheck failure was fixed and not ignored.
- Standalone actual Vercel-preset production build and standalone TypeScript commands: **not run**; sandbox instructions prohibit manual builds/typechecks. Automatic “build OK” is not Vercel production certification.
- Real Chromium at localhost: homepage HTTP 200; navigation to `/auth` with zero startup page errors; native typed information blocked automatic refresh and remained unchanged; offline transition preserved that information; a intercepted `/assets/retired-route.js` 404 followed by its genuine import rejection refreshed the clean tab and recovered the homepage; subsequent preload failure did not reload again. Final homepage screenshot checked after the existing startup intro unmounted.
- Browser fault injection used public routes and synthetic missing asset: it is **not** a real deployment transition or authenticated database verification. First inspection using a second dev-module URL was invalid (created separate module state); rerun through the app's actual installed event listeners supplied the results above.

## Ten requested transition checks

| Scenario | Evidence / remaining check |
| --- | --- |
| Existing user during release | Local per-entry guard tested; real old signed-in deployment needs staging |
| New tab after release | Local homepage/auth startup verified; new production artifact needs staging |
| Refresh old tab | Local recovery refresh verified; old/new assets need staging |
| Route navigation during release | Local homepage → auth verified; deployment overlap needs staging |
| Old JS held by browser | Guard tests cover prior entry identity; real old deployment unverified |
| Stale asset 404 | Real Chromium import against intercepted 404 verified |
| Temporary Supabase startup failure | Read/session unit tests; live external startup fault injection unverified |
| Session restoration failure | Four isolated tests; no live authenticated session available |
| Genuine server route error | Bootstrap 500/retry unit test and genuine React-error Retry tests; published SSR route failure unverified |
| Slow mobile startup | Not verified; needs throttled phone browser against staging |

## Rollout instructions and remaining risks

1. In GitHub/Vercel staging CI run `bun install --frozen-lockfile`, `bunx tsgo --noEmit` (install the native TypeScript checker in CI if absent), `bun run lint`, `bunx vitest run tests/errors tests/auth tests/network`, and `NITRO_PRESET=vercel bun run build`. Keep private keys only in the existing external host's environment, never source control. Confirm generated Vercel output targets the correct adapter.
2. Inspect generated asset hashes, response headers for HTML/JS/CSS/404s, entry diagnostic identifier and server-function deployment routing. Keep deployment A available; load and sign in on A, make an unsaved edit, promote B on staging, then navigate, refresh and open a clean tab. Repeat under slow phone networking and temporary external service failures. Do not delete old assets prematurely.
3. Capture affected deployment IDs, sanitized error categories, asset statuses and corresponding SSR logs. Diagnose the actual production flash before claiming resolution. Do not record participant identifiers, private URL tokens or credentials in the capture/report.
4. Review plan/adapter support for Skew Protection and asset retention outside this change. Obtain explicit approval before any hosted configuration change or production release.

Remaining blockers: exact production incident attribution; real two-deployment and authenticated external checks; standalone Vercel/TypeScript CI evidence; slow-mobile startup; complete legacy error-log privacy/request-correlation review; adapter-compatible old-asset/server-function retention. No production deployment, migration, payment, email or hosted configuration change performed.