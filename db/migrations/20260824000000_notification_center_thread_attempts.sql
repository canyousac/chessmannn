-- Phase 5.7.2 — per-attempt delivery timeline (read layer only, additive).
--
-- 20260823000000 collapsed the feed to one row per delivery thread
-- (root event x recipient x channel) so the organizer sees the CURRENT state.
-- The full attempt history still lives in the outbox but had no read surface:
-- the Timeline dialog could only show counts.
--
-- This adds one SECURITY DEFINER reader that returns every attempt of a
-- thread, newest first, each flagged `is_latest` (the active delivery) or
-- superseded. Nothing is written, no existing function changes.
--
-- Down:
--   drop function if exists public.notification_center_thread(uuid, uuid, text, text);

create or replace function public.notification_center_thread(
  _organization_id uuid,
  _root_event_id uuid,
  _recipient text,
  _channel text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb := '[]'::jsonb;
begin
  if _organization_id is null or _root_event_id is null then
    raise exception 'notification_center_thread: organization_id and root_event_id are required';
  end if;

  if not (public.is_org_member(_organization_id, 'member') or public.has_role(auth.uid(), 'admin')) then
    raise exception 'notification_center_thread: forbidden';
  end if;

  with attempts as (
    select
      d.delivery_id,
      d.event_id,
      d.recipient,
      d.channel,
      d.status,
      d.attempt_count,
      d.last_attempt_at,
      d.next_retry_at,
      d.error_message,
      d.provider_message_id,
      d.created_at,
      e.event_name,
      e.occurred_at,
      public.notification_root_event_id(e.event_id, e.payload) as root_event_id,
      (e.payload ->> 'resent_from_event_id') is not null as is_resend
    from public.notification_deliveries d
    join public.notification_events e on e.event_id = d.event_id
    where e.organization_id = _organization_id
  ),
  thread as (
    select *
    from attempts
    where root_event_id = _root_event_id
      and (_recipient is null or recipient = _recipient)
      and (_channel is null or channel = _channel)
  ),
  ranked as (
    select
      t.*,
      row_number() over (order by t.created_at desc, t.delivery_id desc) as position,
      count(*) over () as attempt_total
    from thread t
  )
  select coalesce(
    (
      select jsonb_agg(row_to_json(r) order by r.position)
      from (
        select
          delivery_id,
          event_id,
          root_event_id,
          recipient,
          channel,
          status,
          attempt_count,
          last_attempt_at,
          next_retry_at,
          error_message,
          provider_message_id,
          created_at,
          event_name,
          occurred_at,
          is_resend,
          attempt_total,
          position,
          -- attempts are numbered oldest-first for humans
          (attempt_total - position + 1) as attempt_number,
          (position = 1) as is_latest,
          (position > 1) as superseded
        from ranked
      ) r
    ),
    '[]'::jsonb
  )
  into v_items;

  return jsonb_build_object('attempts', v_items);
end;
$$;

revoke all on function public.notification_center_thread(uuid, uuid, text, text) from public;
grant execute on function public.notification_center_thread(uuid, uuid, text, text)
  to authenticated, service_role;
