-- PROPOSED ONLY (not auto-applied). Archive becomes an organizational flag
-- independent of lifecycle status and public visibility.
--
-- * Adds nullable archived_at / archived_by to events and tournaments.
-- * Backfills archived_at for rows the legacy behavior archived by setting
--   status = 'archived'. Their status is NOT rewritten: the previous value was
--   overwritten and cannot be recovered safely. Restoring a legacy event
--   requires an explicit organizer-chosen status (docs/legacy-archived-events.md).
-- * No row is deleted; no status, is_public, slug, registration, payment,
--   round or result value changes.
begin;

alter table public.events
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id) on delete set null;

alter table public.tournaments
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id) on delete set null;

update public.events set archived_at = updated_at
  where status = 'archived' and archived_at is null;
update public.tournaments set archived_at = updated_at
  where status = 'archived' and archived_at is null;

create index if not exists events_org_archived_idx on public.events (organization_id, archived_at);
create index if not exists tournaments_org_archived_idx on public.tournaments (organization_id, archived_at);

commit;

-- Inspection (run manually, read-only): events restored to Draft by the old
-- Restore although their sections show they ran. Review each before changing.
--   select e.id, e.name, e.status, e.updated_at,
--          count(t.id) as sections,
--          count(t.id) filter (where t.status = 'finished') as finished_sections
--   from public.events e join public.tournaments t on t.event_id = e.id
--   where e.status = 'draft'
--   group by e.id having count(t.id) filter (where t.status in ('running','finished')) > 0;
