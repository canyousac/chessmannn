-- Migration: 0015 - events (multi-section tournaments / festivals)
-- Purpose: Phase 13 / ADR-0017. Introduces an organizational container above
-- tournaments. A tournament remains the operational (pairing) unit; an event
-- groups several tournaments ("sections") that share venue/schedule metadata.
--
-- Backward compatibility: `tournaments.event_id` is nullable. Existing
-- standalone tournaments keep working unchanged and require no data migration.

create type public.event_status as enum ('draft', 'published', 'running', 'completed', 'archived');

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  slug text not null unique,
  description text,
  venue text,
  city text,
  country text,
  start_date date,
  end_date date,
  website text,
  contact_email text,
  status public.event_status not null default 'draft',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_date_order check (start_date is null or end_date is null or end_date >= start_date)
);

create index events_organization_id_idx on public.events(organization_id);
create index events_status_idx on public.events(status);
create index events_start_date_idx on public.events(start_date);
create unique index events_org_name_unique on public.events(organization_id, lower(name));

grant select, insert, update, delete on public.events to authenticated;
grant all on public.events to service_role;
-- Anonymous spectators may read non-draft events for the public /event/:slug page.
grant select on public.events to anon;

alter table public.events enable row level security;

create policy "events_select_member" on public.events for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "events_select_public" on public.events for select to anon
  using (status <> 'draft');
create policy "events_insert" on public.events for insert to authenticated
  with check (
    (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
    and created_by = auth.uid()
  );
create policy "events_update" on public.events for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "events_delete" on public.events for delete to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));

create trigger trg_events_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

-- Section link + per-section overrides of the inherited event information.
-- All nullable; NULL means "inherit from the event" (or "standalone").
alter table public.tournaments
  add column event_id uuid references public.events(id) on delete set null,
  add column venue text,
  add column start_date date,
  add column end_date date;

create index tournaments_event_id_idx on public.tournaments(event_id);

-- Down:
-- alter table public.tournaments drop column end_date, drop column start_date,
--   drop column venue, drop column event_id;
-- drop table public.events;
-- drop type public.event_status;
