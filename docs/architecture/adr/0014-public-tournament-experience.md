# ADR-0014 — Public Tournament Experience

- **Status:** Accepted
- **Date:** 2026-07-29
- **Phase:** 11
- **Supersedes:** none
- **Related:** ADR-0003 (derived standings), ADR-0004 (RLS model), ADR-0013 (cross table)

## Context

Tournament directors need to share a read-only link so players and spectators
can follow a live event without an account, and they need printable reports and
data exports at the end of it. The engine layer (pairing, results, standings,
cross table) is complete and must not change.

Two constraints shape the design:

1. `public.players` carries PII (email, phone, date of birth) and therefore has
   no `anon` SELECT policy. Spectators still need names and ratings.
2. Standings and the cross table are derived on read and never persisted
   (ADR-0003). The public surface must not become a second source of truth.

## Decision

### 1. Public architecture — one snapshot, one request

A single public server function, `getPublicTournamentSnapshot({ slug })`,
returns everything a spectator page needs: tournament metadata, players,
publicly visible rounds with pairings and results, plus the derived standings
and cross table.

- It is **unauthenticated by design** and must never use
  `requireSupabaseAuth`: public route loaders run during SSR with no bearer
  token. It uses a server-side publishable-key client, so RLS still applies as
  `anon`.
- Player names and ratings come from a narrow `SECURITY DEFINER` function,
  `public_tournament_players(tournament_id)`, which projects only
  `id, name, rating, federation` for tournaments where `is_public = true`. This
  is preferred over an `anon` SELECT policy on `players`, which would expose
  PII columns to any crafted PostgREST query.
- Round visibility is a pure predicate (`isPubliclyVisibleRound`): `completed`
  and `in_progress` rounds are public; a `paired` round is public only once
  `published_at` is set. Directors' unpublished working pairings never leak.
- Mapping and adaptation live in pure modules (`public.mappers.ts`), so the
  projection is unit-testable without a database. The engines are called
  unchanged through `factsToStandingsInput`, guaranteeing spectators see
  exactly the organizer's numbers.
- Derivation happens **server-side** inside the snapshot function. This keeps
  engine modules (which co-locate authenticated server functions) out of the
  client bundle, and lets the browser render from plain JSON. The engine's
  internal `PlayerStatsMap` is dropped at the boundary because a `Map` is not
  serializable; `PublicStandings` carries `rows`, `tiebreakOrder` and
  `roundsCounted`.

Routes are top-level and SSR-rendered so links are crawlable and shareable:

| Route | Purpose |
| --- | --- |
| `/t/$slug` | public layout, loader + SEO metadata |
| `/t/$slug/?tab=…&round=…` | overview, players, standings, pairings, results, cross table |
| `/t/$slug/print` | printable report bundle (`noindex`) |

Nothing under `/t/*` mutates data or renders administrative controls. View
state (`tab`, `round`) lives in the URL, so a director can share "round 4
pairings" directly.

### 2. Realtime strategy — narrow, live-window only

Subscriptions are described by a pure plan (`buildTournamentChannelPlan`) and
executed by one hook (`useTournamentRealtime`):

- **One channel per tournament**, opened only while `status === 'running'`.
  Draft and registration have no boards; completed and archived are immutable,
  so those pages open no socket at all.
- **Two subscriptions, not three:** `rounds` filtered by
  `tournament_id=eq.<id>`, and `results`. `pairings` is deliberately not
  observed — pairing changes always coincide with a round status change, which
  the `rounds` subscription already reports.
- **Coalescing:** events are debounced (750 ms) into a single
  `invalidateQueries` on the one snapshot key, so entering 60 boards causes one
  refetch rather than 60.
- **Fallback polling** (`pollIntervalFor`) covers blocked sockets: 15 s when
  not connected, 60 s when connected, and disabled when the tournament is not
  live or the tab is hidden.

### 3. Export architecture — pure builders, isolated side effect

Export logic is UI-independent and lives under `src/lib/export/`:

- `csv.ts` — RFC-4180 serializer. It also prefixes cells starting with
  `= + - @` with a quote to neutralize spreadsheet formula injection.
- `tournament-export.ts` — record builders (`playerRecords`, …) and file
  builders for players, pairings, results, standings and cross table, in CSV
  and JSON. `buildExport(dataset, format, input)` is the single dispatch point
  so components never branch on dataset.
- `download.ts` — the only module that touches the DOM.

Every export is a pure function of the snapshot, so exports can never disagree
with what the page shows.

### 4. Report generation — data models, not a second UI

`src/lib/reports/tournament-reports.ts` produces a pure `ReportTable`
(`columns`, `rows`, `footnotes`) per report. One component,
`ReportTableView`, renders that model, and it is used both by the interactive
public tabs and by the print bundle. Printing is therefore a stylesheet
concern, not a redesign: `@media print` in `src/styles.css` hides chrome
(`.no-print`), repeats table headers across pages, avoids row splitting, and
page-breaks between reports.

### 5. Performance

- One request per tournament; the shared `publicTournamentQueryOptions` key is
  reused by the view, the print page and exports, so TanStack Query
  deduplicates.
- The snapshot function issues a bounded number of queries and does all joins
  in memory with `Map` lookups (no per-pairing round trips).
- Long tables render the first 100 rows with an explicit "show all" control.
- Realtime replaces polling where available; polling stops on hidden tabs.

## Consequences

**Positive.** Spectator pages are shareable, crawlable and cheap. Exports and
reports are pure, fully unit-tested and cannot drift from the UI. No schema
change to existing tables and no change to the pairing, results or standings
engines.

**Negative / accepted trade-offs.**

- The `results` subscription is unfiltered (the table has no tournament
  column), so a live page receives events for other running tournaments. They
  are cheap and debounced, and the alternative — adding a denormalized column —
  would be a schema change.
- Public standings are computed for the full published set; there is no
  "standings through round N" selector on the public view, since that would
  require a second server round trip. Directors keep that control in the
  authenticated dashboard.
- A new `SECURITY DEFINER` function is added
  (`db/migrations/20260729001200_public_tournament_players.sql`). This is
  additive: no table, column, policy or constraint is modified.