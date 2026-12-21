# Smart FIDE / AICF / KSCA player ID lookup

## Source feasibility (checked Oct 2026)

| Provider | Official API                                                                                                                                                                           | What we use                                                                                       | Status                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------- |
| FIDE     | No public query API. FIDE publishes the full rating list as downloadable TXT/XML files at https://ratings.fide.com/download_lists.phtml with no usage restriction stated on that page. | Monthly import of the official combined list into `public.fide_rating_list`, queried server-side. | Verified lookup by ID and name.        |
| AICF     | Official public player search exists; no documented API, current reusable dataset or automated-use permission found in reviewed sources. See `docs/aicf-lookup-research.md`. | No automated source (no scraping). | Shared manual entry, shown as "not verified". |
| KSCA     | Official Karnataka chess name/ID search exists; no documented API, current licensed dataset or automated-use permission found in reviewed sources. See `docs/ksca-lookup-research.md`. | No automated source (no scraping). | Shared manual entry, shown as "not verified". |

## Architecture

- Contract: `src/lib/player-lookup/types.ts` (`PlayerLookupResult`, `PlayerLookupResponse`, provider metadata).
- Adapters: `src/services/player-lookup/lookup.server.ts`. `fideAdapter` reads the mirrored list; `unavailableAdapter` serves AICF/KSCA. Add an approved source by implementing `ProviderAdapter` and flipping `supportsLookup` in `PROVIDERS`.
- Server function: `lookupPlayerIdentifier` (public, anonymous RLS client, per-caller rate limit of 30 lookups / 10 s).
- UI: `SmartIdentifierField` — 350 ms debounce, 3-character minimum, keyboard/screen-reader combobox, loading/no-results/error/retry states, verified vs manual badge.
- Used in: the player form (FIDE players) and any registration form field keyed `fide_id`, `aicf_id` or `ksca_id`.
- Player creation/editing and grouped Federation IDs use the same control for all three providers. AICF/KSCA preserve invalid text for submit validation and perform no network lookup while their sources are unavailable.
- Selecting a result fills only empty fields (name, federation, rating); nothing typed is overwritten. Records are never merged.
- One FIDE ID per player per organization: server check in create/update plus a partial unique index (created only when existing data has no duplicates).

## Setup

1. Apply `db/migrations/20261028000000_player_identifier_lookup.sql` and
   `db/migrations/20261030000000_fide_import_workflow.sql` to your Supabase project.
2. Sign in as an academy admin and open **Admin → FIDE list** (`/admin/fide`).
3. Download "Combined list STD, BLZ, RPD — TXT" from
   https://ratings.fide.com/download_lists.phtml, pick the ZIP in the page, set
   the list's effective date, and start the import.
4. Repeat monthly. Until the list is loaded, FIDE fields show "lookup not set up" and fall back to manual entry.

## Import workflow (`/admin/fide`)

- The browser decompresses and parses the ZIP (~43 MB → ~318 MB TXT) with
  streaming inflate (`src/lib/player-lookup/fide-zip.ts`); the file never
  passes through a serverless request body or function memory.
- Parsed rows upload in 2,000-row batches to `fide_rating_list_staging` via
  admin-only server functions (`src/services/player-lookup/import.functions.ts`);
  the service-role key stays server-side.
- `fide_activate_import()` swaps staging into the live table in one
  transaction, so search serves the previous list until the new one validates
  (minimum row count + no >20% shrink). A failed or aborted import leaves the
  live table untouched; only one import can run at a time, and runs stuck over
  2 hours are auto-failed so a retry can start.
- After activation the server re-reads a sampled player through the public
  read path (exact ID + name search) and reports the verification in the
  summary.
- The legacy terminal script `scripts/import-fide-list.ts` still works for
  one-off/manual loads but is no longer the recommended path.

No new environment variables are required by the app.
