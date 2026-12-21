-- Event-level organizer entries.
--
-- Players added from an event's "All players" view belong to the event only,
-- not to any tournament. They are stored as approved `source='organizer'`
-- registrations with event_id set and tournament_id NULL, so the event player
-- pool lists them as unassigned. Registration lists already exclude
-- organizer entries.

alter table public.registrations drop constraint if exists registrations_form_required;
alter table public.registrations
  add constraint registrations_form_required
  check (
    (form_id is not null and form_version is not null)
    or (source = 'organizer' and (tournament_id is not null or event_id is not null))
  );

-- Rollback:
--   delete from public.registrations
--    where source = 'organizer' and form_id is null and tournament_id is null;
--   (then restore the previous registrations_form_required constraint)
