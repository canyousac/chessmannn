-- Migration: 0019 - registrations and registration lifecycle audit (Phase 2.1 / ADR-0027)
-- Purpose: Public submissions to a registration form, plus a generic
--          append-only lifecycle audit trail.
--
-- Additive only. `tournament_players` remains the single operational enrollment
-- table read by the pairing engine; approval writes into it.
--
-- SECURITY: registrations carry PII (name, email, phone, dob). RLS is
-- row-level, not column-level, so `anon` receives NO grant on this table.
-- Anonymous submission and status lookup go through narrow SECURITY DEFINER
-- functions added in a later sub-phase (same pattern as ADR-0014).
--
-- Reserved values, so later phases need no enum migration:
--   registration_status: 'payment_pending' (QR Payments), 'checked_in' (Check-in)
--   registration_source: 'ocr' (OCR intake)

create extension if not exists pg_trgm;

create type public.registration_status as enum (
  'pending',
  'payment_pending',
  'waitlisted',
  'approved',
  'checked_in',
  'rejected',
  'cancelled',
  'withdrawn'
);

create type public.registration_source as enum ('public', 'organizer', 'import', 'ocr');

create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  form_id uuid not null references public.registration_forms(id) on delete restrict,
  form_version int not null check (form_version > 0),
  tournament_id uuid references public.tournaments(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  status public.registration_status not null default 'pending',
  source public.registration_source not null default 'public',
  -- Immutable FIFO ordering. Waiting-list position is derived from this
  -- (ADR-0003); it is never stored.
  sequence bigint generated always as identity,
  -- Reserved for later human-facing numbering (badges / payment references /
  -- certificates). Nullable now; nothing generates it in Phase 2.1.
  registration_number text,
  -- Normalised projection of `answers` for indexing, duplicate detection and
  -- player upsert. `answers` remains the complete submitted payload.
  full_name text not null check (char_length(full_name) between 1 and 120),
  normalized_name text not null,
  email text check (email is null or char_length(email) <= 254),
  phone text check (phone is null or char_length(phone) <= 32),
  dob date,
  rating int check (rating is null or (rating >= 0 and rating <= 4000)),
  federation text check (federation is null or char_length(federation) <= 64),
  external_id text check (external_id is null or char_length(external_id) <= 64),
  answers jsonb not null default '{}'::jsonb,
  -- Lifecycle
  player_id uuid references public.players(id) on delete set null,
  tournament_player_id uuid references public.tournament_players(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  public_token text not null unique check (char_length(public_token) between 24 and 64),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint registrations_scope_required
    check (tournament_id is not null or event_id is not null)
);

create index registrations_form_sequence_idx on public.registrations(form_id, sequence);
create index registrations_tournament_status_idx on public.registrations(tournament_id, status);
create index registrations_event_status_idx on public.registrations(event_id, status);
create index registrations_org_normalized_name_idx on public.registrations(organization_id, normalized_name);
create index registrations_org_email_idx on public.registrations(organization_id, lower(email));
create index registrations_org_phone_idx on public.registrations(organization_id, phone);
create index registrations_player_id_idx on public.registrations(player_id);
create index registrations_normalized_name_trgm_idx
  on public.registrations using gin (normalized_name gin_trgm_ops);
-- Reserved numbering is unique per form once it starts being generated.
create unique index registrations_form_number_unique
  on public.registrations(form_id, registration_number)
  where registration_number is not null;

grant select, insert, update, delete on public.registrations to authenticated;
grant all on public.registrations to service_role;
-- Intentionally NO grant to anon: PII table, definer-function access only.

alter table public.registrations enable row level security;

create policy "registrations_select" on public.registrations for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "registrations_insert" on public.registrations for insert to authenticated
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "registrations_update" on public.registrations for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "registrations_delete" on public.registrations for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

create trigger trg_registrations_updated_at
  before update on public.registrations
  for each row execute function public.set_updated_at();

-- Generic append-only lifecycle audit trail. Any later phase (payment
-- captured, message sent, checked in, certificate issued) records itself here
-- with no schema change. Mirrors public.history_log: no client writes.
create table public.registration_events (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 1 and 64),
  from_status public.registration_status,
  to_status public.registration_status,
  actor_id uuid references auth.users(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index registration_events_registration_id_created_at_idx
  on public.registration_events(registration_id, created_at desc);
create index registration_events_organization_id_idx on public.registration_events(organization_id);
create index registration_events_event_type_idx on public.registration_events(event_type);

-- Read-only for clients; writes happen through service_role / definer paths.
grant select on public.registration_events to authenticated;
grant all on public.registration_events to service_role;

alter table public.registration_events enable row level security;

create policy "registration_events_select" on public.registration_events
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));

-- Down:
-- drop table if exists public.registration_events;
-- drop table if exists public.registrations;
-- drop type if exists public.registration_source;
-- drop type if exists public.registration_status;
