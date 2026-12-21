-- Feedback: an event with tournaments opens its form once every tournament is
-- finished/archived, even if the event's own status was never moved to
-- completed. An event with no tournaments is still decided by its own status.

create or replace function public.feedback_form_is_open(_form_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce((
    select f.status <> 'closed'
       and (
         (f.event_id is not null
           and (
             (exists (select 1 from public.tournaments t where t.event_id = f.event_id)
               and not exists (
                 select 1 from public.tournaments t
                 where t.event_id = f.event_id
                   and t.status not in ('finished', 'archived')))
             or
             (not exists (select 1 from public.tournaments t where t.event_id = f.event_id)
               and exists (
                 select 1 from public.events e
                 where e.id = f.event_id and e.status in ('completed', 'archived')))
           ))
         or
         (f.tournament_id is not null
           and exists (
             select 1 from public.tournaments t
             where t.id = f.tournament_id and t.status in ('finished', 'archived')))
       )
    from public.feedback_forms f
    where f.id = _form_id
  ), false);
$fn$;
