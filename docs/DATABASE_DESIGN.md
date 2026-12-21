# Database Design

Status: Living document. Every schema change MUST update this file in the same migration commit.

Conventions:
- All PKs: `uuid default gen_random_uuid()`.
- All tables live in `public`. Every table has explicit `GRANT`s and RLS enabled.
- Timestamps: `created_at timestamptz default now()`, `updated_at timestamptz` where applicable.
- No cached aggregates. Standings, scores, and tiebreaks are always derived on read.

## Entities

### profiles
Mirror of `auth.users` for public display info.
- `id uuid pk references auth.users(id) on delete cascade`
- `display_name text`
- `created_at timestamptz`

### user_roles
- `id uuid pk`
- `user_id uuid references auth.users(id) on delete cascade`
- `role app_role` — enum `('admin','organizer','viewer')`
- unique `(user_id, role)`

Companion function `public.has_role(_user_id, _role) returns boolean` — security definer.

### organizations
Owner scope for clubs, players, tournaments.
- `id uuid pk`
- `name text not null`
- `kind org_kind` — enum `('club','school','federation','academy','other')`
- `owner_id uuid references auth.users(id)`
- `created_at timestamptz`

### organization_members
- `organization_id uuid references organizations(id) on delete cascade`
- `user_id uuid references auth.users(id) on delete cascade`
- `role org_role` — enum `('owner','admin','member')`
- PK `(organization_id, user_id)`

Helper `public.is_org_member(_org_id uuid, _min_role org_role) returns boolean` — security definer.

### clubs
Sub-grouping inside an organization (kept for import fidelity with Python model).
- `id uuid pk`
- `organization_id uuid references organizations(id) on delete cascade`
- `name text not null`
- `owner_id uuid references auth.users(id)`
- `created_at timestamptz`

### players
Organization-scoped player catalog.
- `id uuid pk`
- `organization_id uuid references organizations(id) on delete cascade`
- `name text not null`
- `rating int default 0`
- `gender text`
- `dob date`
- `phone text`
- `email text`
- `federation text`
- `club_id uuid references clubs(id) on delete set null`
- `player_type player_type` — enum `('generic','fide','cfc')`
- `external_id text`
- `created_at timestamptz`

### player_lists
Reusable organizer-defined groups of players (distinct from clubs — see ADR-0015).
- `id uuid pk`
- `organization_id uuid references organizations(id) on delete cascade`
- `name text not null`
- `description text`
- `created_by uuid references auth.users(id)`
- `created_at timestamptz`, `updated_at timestamptz`

### player_list_members
- `player_list_id uuid references player_lists(id) on delete cascade`
- `player_id uuid references players(id) on delete cascade`
- PK `(player_list_id, player_id)` — duplicate membership impossible

### tournaments
- `id uuid pk`
- `organization_id uuid references organizations(id) on delete cascade`
- `owner_id uuid references auth.users(id)`
- `name text not null`
- `slug text unique not null`
- `num_rounds int not null check (num_rounds > 0)`
- `pairing_system pairing_system` — enum `('dutch_swiss','round_robin','manual')`
- `tiebreak_order text[] not null default '{}'`
- `status tournament_status` — enum `('draft','registration','running','finished','archived')`
- `is_public bool default false`
- `current_round int default 0`
- `created_at timestamptz`, `updated_at timestamptz`

### tournament_players
- `id uuid pk`
- `tournament_id uuid references tournaments(id) on delete cascade`
- `player_id uuid references players(id) on delete restrict`
- `seed int`
- `is_active bool default true`
- `withdrawn_round int`
- `has_received_bye bool default false`
- `num_black_games int default 0`
- unique `(tournament_id, player_id)`

Note: `has_received_bye` and `num_black_games` are pairing-engine inputs (not standings). They can be recomputed from `player_round_state` if lost.

### rounds
- `id uuid pk`
- `tournament_id uuid references tournaments(id) on delete cascade`
- `round_number int not null check (round_number > 0)`
- `status round_status` — enum `('pending','paired','in_progress','completed')`
- `bye_player_id uuid references players(id) on delete set null`
- `published_at timestamptz`
- `completed_at timestamptz`
- unique `(tournament_id, round_number)`

### pairings
- `id uuid pk`
- `round_id uuid references rounds(id) on delete cascade`
- `board_number int not null`
- `white_player_id uuid references players(id) on delete restrict`
- `black_player_id uuid references players(id) on delete restrict`
- `is_manual bool default false`
- `is_bye bool default false`
- unique `(round_id, board_number)`

### results
- `id uuid pk`
- `pairing_id uuid unique references pairings(id) on delete cascade`
- `white_score numeric(2,1) not null check (white_score in (0, 0.5, 1))`
- `result_code result_code` — enum `('1-0','0-1','0.5-0.5','bye','forfeit_w','forfeit_b','unplayed')`
- `recorded_by uuid references auth.users(id)`
- `recorded_at timestamptz default now()`

### player_round_state
Raw per-round facts. Source data for derived standings.
- `id uuid pk`
- `tournament_id uuid references tournaments(id) on delete cascade`
- `player_id uuid references players(id) on delete restrict`
- `round_number int not null`
- `color char(1)` — `'W' | 'B' | null` (null = bye)
- `opponent_id uuid references players(id)`
- `result numeric(2,1)`
- `floated bool default false`
- unique `(tournament_id, player_id, round_number)`

### history_log
Append-only audit trail. INSERT via server function only.
- `id uuid pk`
- `tournament_id uuid references tournaments(id) on delete cascade`
- `actor_id uuid references auth.users(id)`
- `event_type text not null`
- `payload jsonb not null default '{}'`
- `created_at timestamptz default now()`

## Indexes

- `players (organization_id)`, `players (lower(name))`, `players (club_id)`
- `tournaments (organization_id)`, `tournaments (slug)` unique, `tournaments (status)`, `tournaments (owner_id)`, partial `tournaments (is_public) where is_public`
- `tournament_players (tournament_id)`, `tournament_players (player_id)`
- `rounds (tournament_id, round_number)` unique, `rounds (bye_player_id)`
- `pairings (round_id, board_number)` unique, `pairings (white_player_id)`, `pairings (black_player_id)`
- `results (pairing_id)` unique, `results (recorded_by)`
- `player_round_state (tournament_id, round_number)`, `player_round_state (tournament_id, player_id)`, `player_round_state (opponent_id)`
- `history_log (tournament_id, created_at desc)`
- `player_lists (organization_id)`, `player_list_members (player_id)`

## INSERT Ownership Guards

- `tournaments` INSERT policy requires `owner_id = auth.uid()` (Migration 0009).
- `results` INSERT policy requires `recorded_by = auth.uid()` (Migration 0009).
- These prevent a client with write access from attributing rows to another user.

## Row Level Security

Every table has RLS enabled. Access is scoped by organization membership; public tournaments allow anonymous SELECT with narrow policies.

- `profiles` — user reads/updates own row.
- `user_roles` — read own; write only via security-definer helpers.
- `organizations` — org members SELECT; owner UPDATE/DELETE.
- `organization_members` — org members SELECT own org; owner/admin manage.
- `clubs`, `players` — SELECT/INSERT/UPDATE/DELETE where `is_org_member(organization_id,'member')` or `has_role(auth.uid(),'admin')`.
- `tournaments` — org members full access; anon SELECT where `is_public = true`.
- Child tables (`tournament_players`, `rounds`, `pairings`, `results`, `player_round_state`) — gated via `EXISTS (SELECT 1 FROM tournaments t WHERE t.id = tournament_id AND (is_org_member(t.organization_id,'member') OR (t.is_public AND <SELECT-only>)))`. Writes restricted to organizers/admins.
- `player_lists`, `player_list_members` — org members (`is_org_member(organization_id,'member')`) or `has_role(auth.uid(),'admin')`; members gated through the parent list's organization.
- `history_log` — SELECT for org members; no client INSERT/UPDATE/DELETE.

## Grants

Every migration that creates a public-schema table includes:

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON public.<table> TO authenticated;
GRANT ALL ON public.<table> TO service_role;
-- Add: GRANT SELECT ON public.<table> TO anon; ONLY when a policy allows anon reads.
```

## Storage Buckets

- `tournament-exports` (private) — post-MVP.

## Migration Discipline

- One purpose per migration file.
- Every migration is idempotent-safe where practical (`create table if not exists` avoided; migrations are ordered).
- Every schema change updates this document in the same commit.

## Migration 0010 — bootstrap_default_org

Adds `public.bootstrap_default_org(_name text) returns table (organization_id uuid, name text, kind public.org_kind, role public.org_role)`.

- `security definer`, `search_path = public`, granted `execute` to `authenticated` only.
- Idempotent: returns the caller's earliest existing membership when one already exists; otherwise creates an `organizations` row (owner = `auth.uid()`) and the matching `owner` row in `organization_members` atomically.
- Rationale: the `organization_members` insert policy requires an existing admin, so a user cannot bootstrap their first organization through user-scoped RLS. See ADR-0008.
- No schema table changes; no policy or grant is loosened.

## Migration 0013 — player_lists

Adds `player_lists` and `player_list_members` (ADR-0015). Additive only: no
existing table, column, policy, grant, or constraint is modified. Both tables
have explicit grants (`authenticated`, `service_role`; no `anon`), RLS enabled,
organization-scoped policies, and cascade deletes. `player_lists` uses the
shared `set_updated_at` trigger.

## Migration 0015 — events (Phase 13, ADR-0017)

### events
Organizational container above tournaments (festivals / multi-section meets).
- `id uuid pk`
- `organization_id uuid references organizations(id) on delete cascade`
- `name text not null`, unique per organization on `lower(name)`
- `slug text unique not null`
- `description text`, `venue text`, `city text`, `country text`
- `start_date date`, `end_date date` — check `end_date >= start_date`
- `website text`, `contact_email text`
- `status event_status` — enum `('draft','published','running','completed','archived')`
- `created_by uuid references auth.users(id) on delete set null`
- `created_at timestamptz`, `updated_at timestamptz` (shared `set_updated_at` trigger)

Indexes: `events (organization_id)`, `events (status)`, `events (start_date)`,
unique `events (organization_id, lower(name))`, unique `events (slug)`.

Grants: `select, insert, update, delete` to `authenticated`; `all` to
`service_role`; `select` to `anon` (public event page).

RLS: org members / admins for all operations; INSERT additionally requires
`created_by = auth.uid()`; `anon` SELECT limited to `status <> \'draft\'`.

### tournaments — added columns
- `event_id uuid references events(id) on delete set null` — **nullable**;
  null means a standalone tournament. No data migration required.
- `venue text`, `start_date date`, `end_date date` — nullable per-section
  overrides of the inherited event information (resolved on read, never
  copied).

Index: `tournaments (event_id)`.

## Migration 0016 — playoffs (Phase 14, ADR-0018)

Additive only: no existing table, column, policy, grant or constraint is
modified. Playoff data is a separate layer; nothing here feeds Swiss scores,
tiebreaks or standings.

New enums: `playoff_type ('single_elimination','double_elimination','round_robin','armageddon')`,
`playoff_status ('draft','running','completed','cancelled')`,
`playoff_purpose ('champion','qualifier','placement','custom')`,
`playoff_match_result ('white_win','black_win','draw')`.

### playoffs
- `id uuid pk`
- `tournament_id uuid references tournaments(id) on delete cascade`
- `name text not null default 'Playoff'`
- `type playoff_type not null default 'single_elimination'`
- `purpose playoff_purpose not null default 'champion'`
- `status playoff_status not null default 'draft'`
- `bracket_size int` — check in `(2, 4, 8)`
- `num_rounds int` — check `> 0`
- `champion_player_id uuid references players(id) on delete set null`
- `notes text`, `created_at`, `updated_at` (shared `set_updated_at` trigger), `completed_at`
- unique `(tournament_id, purpose)`; index on `tournament_id`

### playoff_players
Seeded participants, a subset of the tournament roster.
- `playoff_id`, `player_id`, `seed int > 0`, `tournament_score numeric(5,2)`
- unique `(playoff_id, player_id)` and `(playoff_id, seed)`

### playoff_rounds
Bracket levels (Quarterfinal / Semifinal / Final).
- `playoff_id`, `round_number int > 0`, `label text`, `status round_status`,
  `completed_at`
- unique `(playoff_id, round_number)`

### playoff_matches
One game slot in the bracket.
- `playoff_round_id references playoff_rounds(id) on delete cascade`
- `board_number int > 0`, unique `(playoff_round_id, board_number)`
- `white_player_id`, `black_player_id` — nullable (slot not yet decided);
  check they differ when both are set
- `result playoff_match_result`, `winner_player_id` — a draw stores a result
  with no winner
- `next_match_id uuid references playoff_matches(id) on delete set null`,
  `next_slot text check (next_slot in ('white','black'))` — auto-advance target
- `is_bye boolean` — round-1 slot with no opposing seed
- `replay_count int` — drawn matches are replayed until decisive
- `updated_at` via shared `set_updated_at` trigger

Grants (all four tables): `select, insert, update, delete` to `authenticated`;
`select` to `anon` (public bracket); `all` to `service_role`.

RLS: reads through `can_read_tournament(tournament_id)` (and `is_public` for
`anon`), writes through `can_write_tournament(tournament_id)`, resolved by
joining up to the owning playoff/tournament.

## Final Results (Phase 14.1)

No tables, no columns, no migration. Final Results are derived on read from the
standings engine plus the playoff bracket (ADR-0019) exactly as standings
themselves are derived from raw facts (ADR-0003). Storing a finishing order
would require invalidation on every playoff edit and is therefore rejected.

## Automatic playoff requirement evaluation (ADR-0020, Phase 14.3)

No schema change. The requirement verdict is derived on read from the resolved
standings and is never persisted, for the same reason standings are not
(ADR-0003): it would need invalidation on every result edit.

The only persistence effect is that an automatically drafted playoff is written
with `playoffs.status = 'draft'` (pending organizer review) instead of
`'running'`, and `playoffs.notes` stores the evaluation reason. Qualified
players are locked as `playoff_players` seeds at draft time.


## Migration 0018 — registration forms (Phase 2.1, ADR-0027)

Additive only: no existing table, column, policy, grant or constraint is
modified. Registration is an intake layer above `tournament_players`, which
remains the single operational enrollment table read by the pairing engine.

New enums: `registration_form_status ('draft','published','closed')`,
`registration_approval_mode ('manual','auto','on_payment')`,
`registration_duplicate_policy ('block','warn','allow')`,
`registration_field_type ('text','textarea','email','phone','number','date','select','multiselect','radio','checkbox','boolean','rating','federation','club','file','section_header')`.
`file` and `section_header` are reserved now (rendered in a later sub-phase) so
no breaking enum migration is needed later. `on_payment` is reserved for the QR
Payments phase.

### registration_forms
- `id uuid pk`
- `organization_id uuid references organizations(id) on delete cascade`
- `tournament_id uuid references tournaments(id) on delete cascade` — nullable
- `event_id uuid references events(id) on delete cascade` — nullable
  (schema-ready; the event-level workflow is deferred until the
  tournament-level flow is complete)
- check: at least one of `tournament_id` / `event_id` is present
- `name text not null`, `description text`
- `status registration_form_status not null default 'draft'`
- `version int not null default 1 check (> 0)` — submissions snapshot the
  version so historical answers always render against their captured schema
- `opens_at timestamptz`, `closes_at timestamptz` — check `closes_at > opens_at`
- `capacity int check (null or > 0)` — null means unlimited
- `waitlist_enabled boolean not null default true`
- `approval_mode registration_approval_mode not null default 'manual'`
- `duplicate_policy registration_duplicate_policy not null default 'warn'`
- `confirmation_message text`
- `created_by uuid references auth.users(id) on delete set null`
- `created_at`, `updated_at` (shared `set_updated_at` trigger)

Indexes: `(organization_id)`, `(tournament_id)`, `(event_id)`, `(status)`.

Grants: `select, insert, update, delete` to `authenticated`; `all` to
`service_role`; `select` to `anon` (a form definition contains no PII).

RLS: org members / admins for all operations; INSERT additionally requires
`created_by = auth.uid()` (ADR-0007); DELETE requires org `admin`; `anon`
SELECT limited to `status = 'published'`.

### registration_form_fields
- `id uuid pk`
- `form_id uuid references registration_forms(id) on delete cascade`
- `field_key text not null` — check `^[a-z][a-z0-9_]{0,62}$`; unique per form
- `label text not null` (1–200), `help_text text` (≤ 500)
- `field_type registration_field_type not null`
- `is_required boolean default false`
- `is_system boolean default false` — system fields (`full_name`, `email`,
  `rating`) are relabelable and reorderable but never deletable, and their
  `field_key` is immutable
- `position int not null check (>= 0)`
- `config jsonb not null default '{}'` — options, min/max, regex, single-level
  conditional visibility; shape validated by a Zod discriminated union at save
  time
- `created_at`, `updated_at` (shared trigger)

Index: `(form_id, position)`. Grants and RLS mirror the parent form, resolved
by joining up to `registration_forms`.

### tournaments — added column
- `registration_form_id uuid references registration_forms(id) on delete set null`
  — **nullable** convenience pointer to the active form. No data migration
  required; existing tournaments are unaffected. Index on
  `tournaments (registration_form_id)`.

## Migration 0019 — registrations and lifecycle audit (Phase 2.1, ADR-0027)

Requires `pg_trgm` (created if absent) for fuzzy-name duplicate detection.

New enums:
`registration_status ('pending','payment_pending','waitlisted','approved','checked_in','rejected','cancelled','withdrawn')`
and `registration_source ('public','organizer','import')`.
`payment_pending` and `checked_in` are **reserved** for the QR Payments and
Check-in phases: those phases add legal transitions, not enum migrations.

### registrations
- `id uuid pk`
- `organization_id uuid references organizations(id) on delete cascade`
- `form_id uuid references registration_forms(id) on delete restrict`
- `form_version int not null check (> 0)` — schema snapshot at submit time
- `tournament_id uuid references tournaments(id) on delete cascade` — nullable
- `event_id uuid references events(id) on delete cascade` — nullable
- check: at least one of `tournament_id` / `event_id` is present
- `status registration_status not null default 'pending'`
- `source registration_source not null default 'public'`
- `sequence bigint generated always as identity` — immutable FIFO ordering;
  waiting-list position is `row_number() over (order by sequence)` computed on
  read and never stored (ADR-0003)
- `registration_number text` — **reserved**, nullable, nothing generates it in
  Phase 2.1; partial unique index `(form_id, registration_number) where
  registration_number is not null` so later numbering needs no migration
- Normalised projection of `answers`, used for indexing, duplicate detection
  and player upsert: `full_name text not null` (1–120),
  `normalized_name text not null` (lower / unaccented / whitespace-collapsed),
  `email text` (≤ 254), `phone text` (≤ 32), `dob date`,
  `rating int` (0–4000), `federation text` (≤ 64), `external_id text` (≤ 64)
- `answers jsonb not null default '{}'` — complete submitted payload keyed by
  `field_key`; the projected columns are derived from it, not a replacement
- `player_id uuid references players(id) on delete set null` — set on approval
- `tournament_player_id uuid references tournament_players(id) on delete set null`
  — links the registration to its operational enrollment row (the hook a later
  Check-in phase uses)
- `reviewed_by uuid references auth.users(id) on delete set null`,
  `reviewed_at timestamptz`, `review_note text` (≤ 1000)
- `public_token text not null unique` (24–64 chars, CSPRNG) — grants the
  registrant access to exactly one row
- `submitted_at timestamptz default now()`, `created_at`, `updated_at`
  (shared trigger)

Indexes: `(form_id, sequence)`, `(tournament_id, status)`, `(event_id, status)`,
`(organization_id, normalized_name)`, `(organization_id, lower(email))`,
`(organization_id, phone)`, `(player_id)`, GIN trigram on `normalized_name`,
unique `public_token`, partial unique `(form_id, registration_number)`.

**Deliberately absent**: no `waitlist_position` column and no
`registration_count` column. Capacity consumers are `pending + approved`,
counted on read; capacity is enforced at write time inside a `SECURITY DEFINER`
function so concurrent submissions cannot oversell the last seat.

Grants: `select, insert, update, delete` to `authenticated`; `all` to
`service_role`. **No `anon` grant** — the table carries PII and RLS is
row-level, not column-level, so anonymous submission and token status lookup go
exclusively through narrow `SECURITY DEFINER` functions (same pattern as
Migration 0012 / ADR-0014), added in a later sub-phase.

RLS: org members / admins for select / insert / update; DELETE requires org
`admin`.

### registration_events
Append-only lifecycle audit trail, generically typed so any later phase
(payment captured, message sent, checked in, certificate issued) records itself
with no schema change. Mirrors `history_log`: no client writes.
- `id uuid pk`
- `registration_id uuid references registrations(id) on delete cascade`
- `organization_id uuid references organizations(id) on delete cascade`
- `event_type text not null` (1–64)
- `from_status registration_status`, `to_status registration_status` — nullable,
  so non-transition events (e.g. `message_sent`) are recorded too
- `actor_id uuid references auth.users(id) on delete set null` — null for
  anonymous/public actions
- `payload jsonb not null default '{}'`
- `created_at timestamptz default now()`

Indexes: `(registration_id, created_at desc)`, `(organization_id)`,
`(event_type)`.

Grants: `select` only to `authenticated`; `all` to `service_role`. No client
INSERT / UPDATE / DELETE.

RLS: SELECT for org members / admins.

---

# Phase 3 — QR Payment schema

Additive only. No Phase 1 or Phase 2 table, column, policy, grant or constraint
is modified. Payment is a fact about money; `registrations` remains the single
authority on enrolment, and no payment migration writes registration status.

New enums: `payment_provider ('qr_upi', …)`, `payment_method ('upi_qr', …)`,
`payment_status ('submitted','pending_verification','approved','rejected')`.
The payment
status enum mirrors `src/lib/payment/status.ts` exactly; the state machine is
not duplicated in SQL beyond the transition guard inside
`organizer_decide_payment`.

## organization_payment_methods (migration `20260803000800`)

Per-organization QR/UPI configuration.

- `id uuid pk`
- `organization_id uuid references organizations(id) on delete cascade`
- `organization_name text` — display name on the payment screen; academies
  often collect under a different brand than their org name
- `provider payment_provider default 'qr_upi'`, `method payment_method default 'upi_qr'`
- `qr_image_path text` — storage object path in the `payment-qr` bucket, never
  a data URL
- `upi_id text`, `account_holder_name text`, `instructions text`
- `active boolean default true`
- `created_by`, `created_at`, `updated_at`

Constraint `organization_payment_methods_target_required`: a `upi_qr` method
must carry a QR path or a UPI id — mirrors `validateOrganizationPaymentMethod()`.

Indexes: `(organization_id)`; unique partial `(organization_id) where active`
(one active configuration per organization).

Grants: full CRUD to `authenticated`, `all` to `service_role`. **No `anon`
grant** — the public payment screen reads through a `security definer`
function, so the anonymous role never touches the table directly.

## tournament_payment_settings (migration `20260803000900`)

Per-tournament fee configuration, one row per tournament (`tournament_id` is
unique).

- `entry_fee numeric(10,2) default 0`, `currency text check ~ '^[A-Z]{3}$'`
- `provider payment_provider` — nullable, because a free tournament needs none
- `custom_instructions text`, `allow_free_registration boolean default true`

Constraint `tournament_payment_settings_provider_required`: a paid tournament
must say how it is paid (`entry_fee = 0 or provider is not null`) — mirrors
`validateTournamentPaymentSettings()`.

Grants: CRUD to `authenticated`, `all` to `service_role`; no `anon`.

## registration_payments (migration `20260803001000`)

One payment record per registration (`registration_id` unique). A history of
attempts already lives in `registration_events`, so this table is current
state, not a ledger.

- `status payment_status default 'submitted'`, `amount`, `currency`
- Player proof: `screenshot_path`, `screenshot_uploaded_at`, `utr`, `notes`,
  `submitted_at`
- Organizer decision: `verified_by`, `verified_at`, `verification_note`
Constraint `registration_payments_screenshot_stamp`: proof path and upload
timestamp are present or absent together.

Indexes: `(organization_id, status)`, `(tournament_id, status)`, and a unique
partial `(organization_id, utr) where utr is not null` — a duplicate bank
reference inside one organization is a red flag, not a coincidence.

## Verification columns and audit trail (migration `20260803001100`)

Added to `registration_payments`: `internal_notes text`,
`reupload_requested_at timestamptz`. Organizer-only notes live in
`internal_notes`; the screenshot itself is the evidence and is read by a human.

New table `registration_payment_events`: `payment_id`, `registration_id`,
`organization_id`, `event_type`, `from_status`, `to_status`, `actor_id`,
`note`, `payload jsonb`, `created_at`. Indexes `(payment_id, created_at desc)`
and `(organization_id)`. Grants: `select` only to `authenticated`, `all` to
`service_role` — no client INSERT/UPDATE/DELETE; events are written inside
`organizer_decide_payment`.

Function `organizer_decide_payment(_payment_id, _decision, _note)` —
`security invoker`, mirrors the TypeScript state machine
(`approve`, `reject`, `request_reupload`), raises
`PAYMENT_TRANSITION_INVALID` on anything else, and writes the status change and
its audit event in one transaction. It does **not** touch registration status.

Index added: `(tournament_id, submitted_at desc)`.

## Reporting (migration `20260803001200`)

Function `organizer_payment_report(_tournament_id, _days)` — `security
invoker`, returns one `jsonb` document: status counts, amounts per status,
re-upload count, turnaround percentiles via `percentile_cont` (average, median, fastest,
slowest) and a per-day trend array. Read-only.

The payload is fixed-size and independent of payment volume, which is what lets
the organizer UI report on a 10,000-submission tournament without loading a
single payment row. `security invoker` keeps the existing organizer RLS
policies on `registration_payments` as the only authorization rule.

Indexes added: `(tournament_id, status)`, `(tournament_id, verified_at)`.

See ADR-0028 (QR payment), ADR-0030 (reporting and scale) and ADR-0033 (OCR
removal).

## OCR removal (migration `20260810000000`)

Drops every OCR object: the `ocr_*` columns on `registration_payments`, the
`payment_ocr_status` enum, `public_record_payment_ocr`, the OCR indexes and the
`'ocr'` value of `registration_source`. `organizer_payment_report` is rebuilt
without the confidence and OCR-status aggregates. Forward-only; see ADR-0033.
