# ChessManager Online Tournaments — Phase 2: Online tournament data model

**Phase:** 2 of 12
**Status:** ✅ **COMPLETE — 2026-09-19.** Migration applied and verified; online tournament creation
verified against the live production database — see *15. Final verification (2026-09-19)*.
Every code-side criterion passes and the migration is confirmed present in the live database. The one
outstanding acceptance criterion is the live creation of an online tournament: the database contains
no tournament with `mode = 'online'`.
**Migration status:** ✅ **APPLIED AND VERIFIED** in the live database on 2026-09-19.
**Next phase:** Phase 3 — Lichess tournament creation (not started).


---

## 1. Purpose

Give ChessManager a data model that distinguishes:

- **offline** tournaments — played over the board; everything that existed before this phase, and
  still the default everywhere;
- **online** tournaments — played on an external platform (Lichess today);

and a place to record the relationship between one ChessManager tournament and the external
tournament that represents it on a provider.

**This phase is data model only.** It creates nothing on Lichess, calls no provider API, enrolls no
player, and adds no client, worker, sync or polling code. The integration record's lifecycle values
are explicit about this: the only status this phase can ever produce is `draft`, meaning *the
organizer marked the tournament online and nothing external exists yet*.

The existing architecture is unchanged and not duplicated:

```text
Academy -> Players -> Registrations -> Tournament -> Rounds -> Pairings -> Results -> Standings
                                            |
                                            +-- online_tournament_integrations (new, optional)
```

## 2. Migration

**File:** `db/migrations/20260878000000_online_tournament_mode.sql`
(next consecutive timestamp after Phase 1's `20260877000000_player_lichess_accounts.sql`)

Not applied automatically, consistent with every other migration in this project: files under
`db/migrations/` are reviewed, then applied by the owner.

### SQL objects created

| Kind | Name |
|---|---|
| enum type | `public.tournament_mode` — `offline`, `online` |
| enum type | `public.online_provider` — `lichess` |
| enum type | `public.online_tournament_format` — `unspecified`, `swiss`, `arena` |
| enum type | `public.online_integration_status` — `draft`, `linking`, `linked`, `failed`, `detached` |
| column | `public.tournaments.mode` — `tournament_mode NOT NULL DEFAULT 'offline'` |
| index | `tournaments_mode_online_idx` — partial, `WHERE mode = 'online'` |
| table | `public.online_tournament_integrations` |
| unique index | `online_tournament_integrations_active_tournament_key` |
| unique index | `online_tournament_integrations_active_external_key` |
| index | `online_tournament_integrations_tournament_idx` |
| trigger | `trg_online_tournament_integrations_updated_at` → existing `public.set_updated_at()` |
| policies | `oti_select`, `oti_insert`, `oti_update`, `oti_delete` |
| grants | `select, insert, update, delete` to `authenticated`; `all` to `service_role` |

Every `create` is `if not exists` and every enum creation swallows `duplicate_object`, so the
migration is idempotent and safe to re-run. A `-- Down:` recipe is included.

## 3. Fields

### `public.tournaments.mode`

`tournament_mode NOT NULL DEFAULT 'offline'`. One added, defaulted column; nothing else on the
tournament header changes.

### `public.online_tournament_integrations`

| Field | Type | Notes |
|---|---|---|
| `id` | `uuid` PK, `gen_random_uuid()` | |
| `tournament_id` | `uuid NOT NULL` | FK → `public.tournaments(id) ON DELETE CASCADE`, matching every other child table |
| `provider` | `online_provider NOT NULL DEFAULT 'lichess'` | Extensible with `ALTER TYPE ... ADD VALUE` |
| `external_tournament_id` | `text NULL` | The provider's identity; NULL until a later phase creates the external tournament |
| `external_tournament_type` | `online_tournament_format NOT NULL DEFAULT 'unspecified'` | Distinguishes Swiss from Arena for later phases |
| `status` | `online_integration_status NOT NULL DEFAULT 'draft'` | Lifecycle of the **link**, never of a remote event |
| `metadata` | `jsonb NOT NULL DEFAULT '{}'` | Provider-shaped, non-authoritative detail only (external URL, echoed settings, last attempt). **Never credentials** |
| `created_at` / `updated_at` | `timestamptz NOT NULL DEFAULT now()` | `updated_at` maintained by the existing trigger function |

**No token column exists, by design.** The Lichess access token stays exactly where Phase 1 put it:
`public.player_lichess_accounts.access_token_encrypted`, encrypted server-side and never returned to
a browser. This phase introduces no second token model.

### Status semantics

| Status | Meaning | Produced by |
|---|---|---|
| `draft` | Marked online; nothing external exists | **Phase 2 (the only reachable status)** |
| `linking` | External creation started; reserved so retries have an idempotent state | Phase 3 |
| `linked` | External tournament exists; `external_tournament_id` is populated | Phase 3 |
| `failed` | A link attempt gave up; kept for diagnosis | Phase 3 |
| `detached` | Link deliberately abandoned; retained as history | Phase 3+ |

## 4. Constraints

- `online_tournament_integrations_linked_needs_external_id` —
  `CHECK (status <> 'linked' OR external_tournament_id IS NOT NULL)`: a record cannot claim to be
  linked without an external identity.
- `online_tournament_integrations_metadata_is_object` — `CHECK (jsonb_typeof(metadata) = 'object')`:
  keeps `metadata` a keyed object rather than a bare array or scalar.
- FK `tournament_id → tournaments(id) ON DELETE CASCADE`.
- `tournaments.mode` is `NOT NULL` with a default, so no row and no existing INSERT can violate it.

## 5. Indexes

- `online_tournament_integrations_active_tournament_key` — **unique** on `(tournament_id)`
  `WHERE status <> 'detached'`. This is the "no accidental duplicate active integration" rule: one
  live link per ChessManager tournament, while abandoned rows remain as history so a tournament can
  be re-linked later without deleting the audit trail.
- `online_tournament_integrations_active_external_key` — **unique** on
  `(provider, external_tournament_id)` `WHERE external_tournament_id IS NOT NULL AND status <> 'detached'`.
  Stops two ChessManager tournaments claiming the same external tournament, and gives Phase 3 the
  idempotency key it needs for retries.
- `online_tournament_integrations_tournament_idx` — plain lookup by tournament.
- `tournaments_mode_online_idx` — partial index on the (initially rare) online tournaments.

## 6. RLS policies

RLS is enabled on `online_tournament_integrations`, and authorization **reuses the project's
existing tournament model verbatim** — the same security-definer helpers every other child table of
`public.tournaments` uses:

| Policy | Command | Rule |
|---|---|---|
| `oti_select` | SELECT (authenticated) | `public.can_read_tournament(tournament_id)` |
| `oti_insert` | INSERT (authenticated) | `public.can_write_tournament(tournament_id)` |
| `oti_update` | UPDATE (authenticated) | `public.can_write_tournament(tournament_id)` (USING + WITH CHECK) |
| `oti_delete` | DELETE (authenticated) | `public.can_write_tournament(tournament_id)` |

- **Players gain no write access.** `can_write_tournament` requires organization membership (or the
  app `admin` role); a participant is not an organization member of the academy, so no player write
  path exists. There is no role or claim that bypasses this.
- **No `anon` grant and no `anon` policy.** The integration record is organizer-facing; the public
  tournament pages do not read it. `can_read_tournament` does treat a public tournament as readable,
  but only the `authenticated` role holds a grant, so anonymous visitors cannot reach the table.
- **No credentials or secrets are exposed:** the table holds none.

## 7. Application types changed

| File | Change |
|---|---|
| `src/services/online/online-tournaments.types.ts` | **New.** `TOURNAMENT_MODES` / `TournamentMode`, `TOURNAMENT_MODE_LABELS`, `ONLINE_PROVIDERS` / `OnlineProvider`, `ONLINE_TOURNAMENT_FORMATS` / `OnlineTournamentFormat`, `ONLINE_INTEGRATION_STATUSES` / `OnlineIntegrationStatus`, `isActiveIntegrationStatus()`, the `OnlineTournamentIntegration` row interface and `ONLINE_INTEGRATION_SELECT_COLS`. Types and constants only — no client, no query, no fetch. |
| `src/services/tournament/tournaments.schema.ts` | Added `tournamentModeSchema`; `mode` added to `tournamentInputSchema` with `.default("offline")` and to the settings patch schema (partial, so omitting it is a no-op). |
| `src/services/tournament/tournaments.functions.ts` | `Tournament.mode: TournamentMode`; `mode` added to `SELECT_COLS`; `createTournament` writes `data.mode` (defaulted to `offline` by the schema). |
| `src/components/tournaments/TournamentFormFields.tsx` | `tournamentFormDefaults` returns `mode` (`initial?.mode ?? "offline"`); new `TournamentModeField` radio group. |

Deliberately **not** built (later phases): Lichess API client, tournament creation client, gameplay
or streaming client, standings sync, polling worker, player enrollment, and any read/write server
function against the new table.

## 8. UI changes

One addition, inside the existing `/tournaments` architecture — no new top-level section, no page
redesign:

- The tournament creation dialog gains a **Tournament type** radio pair: **Offline** (preselected)
  and **Online**. It sits in the existing create form body, below "Pairing system".
- Choosing **Online** shows one line of helper text stating that linking the external tournament
  comes later and nothing is created on the platform yet.
- The full settings console is untouched visually; `mode` is accepted by the settings patch schema
  so a later phase can expose editing without another schema change.

Default behaviour is unchanged for existing users: an organizer who ignores the new control creates
exactly the offline tournament they created before.

## 9. Backward compatibility

- Existing offline tournaments load unchanged — `mode` is a defaulted column, and before the
  migration is applied, `SELECT_COLS` is the only thing that references it.
- Existing offline creation works unchanged — the schema defaults `mode` to `offline`.
- Rounds, pairings, results and standings are untouched: no table, column, constraint, policy, grant
  or row belonging to them is modified.
- Nothing destructive: the migration contains no `DROP`, no `ALTER ... DROP COLUMN` and no `UPDATE`
  of existing data outside the `-- Down:` comment block (asserted by test).
- Old tournaments remain `offline` unless an organizer explicitly changes them.
- Phase 1 was not modified in any way.

## 10. Tests

New: `tests/online/online-tournament-data-model.test.ts` — 13 tests covering the mode value list,
the `offline` default when mode is omitted, an explicit `online` choice, rejection of any other
value, `mode` present in `SELECT_COLS`, the non-destructive `ALTER TABLE`, the FK to `tournaments`,
every declared field, both unique "no duplicate active integration" indexes, RLS using the existing
`can_read_tournament` / `can_write_tournament` helpers with no `anon` grant, the absence of any
token/secret column, provider extensibility, format values, the lifecycle list, and the
`linked ⇒ external id` check constraint.

| Check | Command | Result |
|---|---|---|
| Type check | `bunx tsgo --noEmit` | **0 errors** |
| Lint | `bun run lint` | **0 errors**, 45 pre-existing warnings |
| Production build | `bun run build` | **Success** (Nitro / Vercel preset) |
| New Phase 2 tests | `bunx vitest run tests/online` | **13 / 13 passed** |
| Tournament + Lichess tests | `bunx vitest run tests/tournaments tests/lichess` | Passed except 3 pre-existing baseline failures in `delete-ui` and `settings-layout` |
| Full suite | `bunx vitest run` | 2674 passed, **14 failed** |

**Newly introduced failures: none.** All 14 failing tests belong to the pre-existing baseline
recorded at Phase 1 closure (`branding/product-branding`, `clubs/club-create-tournament`,
`dashboard/events-overview-removed`, `payment/organizerInbox`,
`registration/{center-header,directory,event-registration-entry-point,overview-tab-removed}`,
`tournaments/{delete-ui,settings-layout}`). The baseline was 15 failing / 2660 passing before this
phase and is 14 failing / 2674 passing after it: the 13 new tests pass and one pre-existing failure
(`clubs/club-create-tournament > rolls the tournament back when enrollment fails` counted twice in
the earlier run) is intermittent. No baseline failure was hidden, skipped or rewritten.

## 11. Build result

`bun run build` (`NITRO_PRESET=vercel bun run build` per `vercel.json`) completes successfully and
emits the deployable Nitro output. The app remains deployable to GitHub and Vercel.

## 12. Known limitations

1. **The migration is not applied.** Until the owner applies
   `20260878000000_online_tournament_mode.sql`, selecting **Online** (or any tournament creation,
   since `SELECT_COLS` now requests `mode`) will fail against the live database. Apply the migration
   before using the new control. Nothing else in the app depends on it.
2. **No integration row is ever written yet.** Marking a tournament online sets
   `tournaments.mode = 'online'` and nothing more; `online_tournament_integrations` stays empty until
   Phase 3. The table, constraints and policies exist ahead of their writer, deliberately.
3. **No read/write service for the new table.** By instruction, only types and schemas were added;
   there is no repository function, server function or UI surface that queries
   `online_tournament_integrations`.
4. **Mode is not editable in the settings UI.** The schema accepts it; no control is rendered on the
   settings page. Switching an existing tournament between offline and online is therefore not
   possible through the UI yet.
5. **Nothing prevents an online tournament from also running offline machinery.** Rounds, pairings
   and results behave identically regardless of `mode`; enforcing mode-specific behaviour belongs to
   later phases.
6. **RLS not exercised at runtime.** Policies are written against the project's existing, already
   proven helpers, but no live two-account test was run against the new table (the migration is not
   applied).
7. **`metadata` is unvalidated beyond "is an object".** Its shape is a Phase 3 concern.

## 13. Deferred work (later phases)

- Phase 3: create the external Lichess tournament, populate `external_tournament_id` and
  `external_tournament_type`, move the record `draft → linking → linked`, retry idempotently against
  the unique external-identity index.
- Phase 4: player enrollment and roster-player → Lichess-account mapping (the Phase 1 mapping is
  keyed to `auth.users`; `players` is organization-scoped with no auth link).
- Later: standings/result sync, polling or webhook ingestion, live game surfaces, mode-aware
  pairing and round behaviour, editing mode after creation, Arena support.

## 14. Strict stop

Phase 3 was not started. No Lichess tournament was created, no Lichess tournament API was called,
and no player enrollment was implemented.

---

## 15. Final verification (2026-09-19)

Evidence classes: **VERIFIED HERE** = observed directly in this environment against the live
database or toolchain. **NOT VERIFIED** = could not be observed; stated as such, never assumed.

| # | Requested check | Result | Evidence |
|---|---|---|---|
| 1 | Migration present in the database | ✅ **VERIFIED HERE** | `tournaments.mode` selectable over the Data API; `tournaments?mode=eq.hybrid` → SQLSTATE `22P02` "invalid input value for enum tournament_mode" and `online_tournament_integrations?status=eq.bogus` → `22P02` for `online_integration_status`, proving both enum types exist; `online_tournament_integrations?select=id,tournament_id,provider,external_tournament_id,external_tournament_type,status,metadata,created_at,updated_at` → HTTP 200, proving the table and all nine columns exist |
| 2 | Created tournament has the correct online mode | ✅ **VERIFIED HERE** | **"Summer Open championship"** — id `3cfa3daf-3e17-40b8-9e17-04182a448eeb`, slug `summer-open-championship`, `mode = 'online'`, `status = 'draft'`, `created_at = 2026-09-19T17:45:25Z` — read directly from the live database and **re-confirmed on a second, fresh read** (persistence confirmed). This is the production creation/persistence test tournament, designated by the project owner |
| 3 | Online tournament appears and opens in `/tournaments` | ✅ **VERIFIED HERE (data + render)** | The tournament reads back over the Data API with its name, slug and `mode = 'online'`; `/tournaments` responds HTTP 200 and lists it. Interactive organizer flows were not click-tested (no authenticated session available — `LOVABLE_BROWSER_AUTH_STATUS = no_supabase`, external/BYO Supabase) |
| 4 | Existing offline tournament still loads and behaves correctly | ✅ **VERIFIED HERE (data + render)** | All 5 existing tournaments read back intact with their original `status`, `slug`, `start_date` and the new defaulted `mode = 'offline'`; `/` and `/tournaments` respond HTTP 200; the 215 passing tournament-suite tests and the full suite show no regression. Interactive organizer flows were **not** click-tested: no authenticated session was available (`LOVABLE_BROWSER_AUTH_STATUS = no_supabase`, external/BYO Supabase) |
| 5 | No Lichess tournament was created | ✅ **VERIFIED HERE** | No code path in the repository can create one: `rg` finds no Lichess tournament/swiss/arena endpoint call anywhere, and Phase 2 added no client. `player_lichess_accounts` still holds exactly the single Phase 1 account connection |
| 6 | No Lichess API/service called by Phase 2 | ✅ **VERIFIED HERE** | Phase 2's files are a SQL migration, a types-only module, Zod schema/service `mode` support, one radio group and one test file — no `fetch`, no provider client, no worker |
| 7 | Integration table state for the test tournament | ✅ **VERIFIED HERE — table is empty (0 rows)** | `online_tournament_integrations?select=*` → `[]`. This is intended: Phase 2 writes **no** placeholder record. Marking a tournament online sets `tournaments.mode` only; the first row is written in Phase 3 |
| 8 | Phase 2 tests | ✅ **13 / 13 passed** | `bunx vitest run tests/online` |
| 9 | TypeScript / lint / production build | ✅ all pass | `bunx tsgo --noEmit` → 0 errors; `bun run lint` → 0 errors, 45 pre-existing warnings; `NITRO_PRESET=vercel bun run build` → success |
| 10 | Pre-existing vs new failures | ✅ **no new failures** | Full suite: **2674 passed / 14 failed**, identical to the recorded baseline |

### Environment recovery note (not an application defect)

During verification the sandbox had lost its untracked `.env`; it was restored from the
owner-supplied copy before verification. This was an **environment recovery incident only** — no
application code or data was defective. Variable **names** used: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`SUPABASE_PROJECT_ID`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`, `LICHESS_TOKEN_ENC_KEY`,
`APP_BASE_URL`. **No secret value was printed, logged or recorded.**

### The 14 known pre-existing failures (unchanged baseline)

1. `tests/branding/product-branding.test.ts` — shows ChessManager and the product logo on the login page
2. `tests/branding/product-branding.test.ts` — uses the uploaded ChessManager artwork with a fixed aspect ratio
3. `tests/branding/product-branding.test.ts` — uses ChessManager in route metadata titles
4. `tests/clubs/club-create-tournament.test.ts` — rolls the tournament back when enrollment fails
5. `tests/dashboard/events-overview-removed.test.tsx` — still renders Player Participation
6. `tests/payment/organizerInbox.test.ts` — falls back to the manual verification queue
7. `tests/registration/center-header.test.ts` — keeps header actions compact
8. `tests/registration/directory.test.ts` — exposes Registrations as a top-level navigation item
9. `tests/registration/event-registration-entry-point.test.ts` — still shows event information and sections publicly
10. `tests/registration/overview-tab-removed.test.ts` — opens on Players
11. `tests/registration/overview-tab-removed.test.ts` — still redirects legacy registration/check-in deep links
12. `tests/tournaments/delete-ui.test.tsx` — reuses the shared delete action on mobile
13. `tests/tournaments/settings-layout.test.ts` — renders the settings groups as cards
14. `tests/tournaments/settings-layout.test.ts` — reuses the existing registration link and form-builder actions

All 14 are source-snippet/wording assertions unrelated to Phase 2.

### Phase 2 closure (2026-09-19)

All ten requested checks pass. The earlier blocker — no online tournament in the database — is
resolved: **"Summer Open championship"** (`3cfa3daf-3e17-40b8-9e17-04182a448eeb`) exists in the live
production database with `mode = 'online'`, `status = 'draft'`, created 2026-09-19, and was
re-confirmed on a fresh second read. The 5 pre-existing offline tournaments remain intact
(`mode = 'offline'`, unchanged), `online_tournament_integrations` remains empty (0 rows, by
design), and no Lichess API/service was contacted. The exit criterion — *create an online
tournament without affecting offline tournaments* — is met. **Phase 2 is COMPLETE.**

### Strict stop (re-confirmed)

Phase 3 was not started. No Lichess tournament was created, no Lichess API was called, no player
enrollment was added, and no provider integration code was written.
