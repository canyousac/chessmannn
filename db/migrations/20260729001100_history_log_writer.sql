-- Migration: 0011 - history_log writer (Phase 9)
-- Purpose: history_log is append-only and grants writes only to service_role.
-- Server functions run as the signed-in user via RLS, so we need a
-- SECURITY DEFINER function that authenticated code can call to insert audit
-- rows. Access is gated by the same can_write_tournament predicate used by
-- the parent-table RLS policies.

create or replace function public.log_history_event(
  _tournament_id uuid,
  _event_type text,
  _payload jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _id uuid;
begin
  if _tournament_id is null then
    raise exception 'tournament_id is required';
  end if;
  if not public.can_write_tournament(_tournament_id) then
    raise exception 'not authorised to log events for this tournament';
  end if;

  insert into public.history_log(tournament_id, actor_id, event_type, payload)
  values (_tournament_id, auth.uid(), _event_type, coalesce(_payload, '{}'::jsonb))
  returning id into _id;

  return _id;
end;
$$;

revoke all on function public.log_history_event(uuid, text, jsonb) from public;
grant execute on function public.log_history_event(uuid, text, jsonb) to authenticated;

-- Down:
-- drop function if exists public.log_history_event(uuid, text, jsonb);
