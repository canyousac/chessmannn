# Legacy archived events

Before migration `20261112000100_archive_flag_separate_from_status`, archiving an
event overwrote `events.status` with `'archived'`. The previous status was not
stored anywhere:

- `events` has no status history table.
- `history_log` is tournament-scoped and never records event status.
- `academy_audit_log` records academy/Arbiter actions, not event status.
- `updated_at` only tells when the row last changed.

So the previous status **cannot be recovered reliably** and is never inferred.

## Behaviour

- The migration sets `archived_at = updated_at` on legacy rows and leaves
  `status = 'archived'` untouched. Nothing is published, unpublished or deleted.
- While archived, a legacy event keeps the public visibility it already had
  (public reads allow any status except `draft`), so existing links keep working.
- Restore of a legacy event requires the organizer to choose Draft, Published or
  Completed in the restore dialog. No option is preselected. The server refuses
  a legacy restore without an explicit choice (409).
- Flag-archived events (new behaviour) restore with their status unchanged.
- Tournaments archived by the legacy behaviour restore with a status derived
  from their recorded rounds (`deriveTournamentLifecycleStatus`); their
  `is_public` flag is never changed.

## Reviewing legacy events (read-only)

```sql
select e.id, e.name, e.updated_at,
       count(t.id) as sections,
       count(t.id) filter (where t.status = 'finished') as finished_sections
from public.events e
left join public.tournaments t on t.event_id = e.id
where e.status = 'archived'
group by e.id
order by e.updated_at desc;
```

Use the result to decide each event's status, then restore it from the app.
