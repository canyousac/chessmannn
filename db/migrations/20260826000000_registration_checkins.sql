-- Phase 6.0 Sprint 1 — tournament day check-in foundation (additive only).
--
-- Attendance is stored in its own table keyed 1:1 to a registration. Nothing
-- about registration, payment, notification or pairing changes: no column is
-- altered, no function is redefined, no policy is replaced. The reserved
-- 'checked_in' registration status (20260803000200) is deliberately NOT written
-- by this migration — attendance is a separate, reversible fact so the existing
-- status machine keeps its current transitions.
--
-- Later sprints (QR scanning, manual check-in, undo, pairing integration) write
-- through this table only; `method` already carries the intake channel.
--
-- Down:
--   drop table if exists public.registration_checkins;

create table if not exists public.registration_checkins (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null unique
    references public.registrations(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  -- Attendance state. Kept explicit (rather than "row exists = present") so a
  -- later undo keeps the audit row and its timestamps.
  checked_in boolean not null default true,
  checked_in_at timestamptz not null default now(),
  checked_in_by uuid references auth.users(id) on delete set null,
  -- Intake channel: 'qr' and 'kiosk' are reserved for later sprints.
  method text not null default 'manual'
    check (method in ('manual', 'qr', 'kiosk', 'import')),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists registration_checkins_tournament_idx
  on public.registration_checkins (tournament_id, checked_in);
create index if not exists registration_checkins_org_idx
  on public.registration_checkins (organization_id, checked_in_at desc);

grant select, insert, update, delete on public.registration_checkins to authenticated;
grant all on public.registration_checkins to service_role;
-- Intentionally NO grant to anon: attendance joins to a PII table.

alter table public.registration_checkins enable row level security;

drop policy if exists "registration_checkins_select" on public.registration_checkins;
create policy "registration_checkins_select" on public.registration_checkins
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));

drop policy if exists "registration_checkins_insert" on public.registration_checkins;
create policy "registration_checkins_insert" on public.registration_checkins
  for insert to authenticated
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));

drop policy if exists "registration_checkins_update" on public.registration_checkins;
create policy "registration_checkins_update" on public.registration_checkins
  for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));

drop policy if exists "registration_checkins_delete" on public.registration_checkins;
create policy "registration_checkins_delete" on public.registration_checkins
  for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

drop trigger if exists trg_registration_checkins_updated_at on public.registration_checkins;
create trigger trg_registration_checkins_updated_at
  before update on public.registration_checkins
  for each row execute function public.set_updated_at();
