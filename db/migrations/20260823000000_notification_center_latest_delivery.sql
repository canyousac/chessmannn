-- Phase 5.7.1 — Notification Center shows the CURRENT state of a notification.
--
-- Root cause fixed here (read layer only; no writer, table, policy or workflow
-- changes):
--
--   notification_center_feed returned one row per raw delivery attempt. A
--   notification that first failed and was then delivered (either by a second
--   dispatch or by an organizer resend, which republishes as a NEW event whose
--   payload carries `resent_from_event_id`) kept its old `failed` row in the
--   feed forever. The organizer saw "Failed" for a message the provider had
--   accepted, and notification_center_stats counted the superseded failure in
--   the failure totals / failure reasons.
--
-- The outbox keeps every attempt — nothing is deleted or rewritten. The feed
-- now collapses attempts into a delivery thread and reports the latest one.
--
-- Thread = (root event, recipient, channel), where the root event follows the
-- resend chain through payload->>'resent_from_event_id'. Within a thread the
-- most recent delivery row wins (order by created_at desc, delivery_id desc);
-- earlier attempts are surfaced as attempt/history counts instead of as
-- separate, stale rows.
--
-- `event_id` in a feed row is the event of the LATEST attempt, so Resend always
-- acts on the current state; `root_event_id` identifies the thread.
--
-- Down:
--   re-create both functions from 20260822000000_notification_center.sql
--   drop function if exists public.notification_root_event_id(uuid, jsonb);

-- Resolves the head of a resend chain. Resends republish as a new event whose
-- payload records the event it was resent from; everything else is its own
-- root. A malformed value degrades to "own root" instead of raising.
create or replace function public.notification_root_event_id(_event_id uuid, _payload jsonb)
returns uuid
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(_payload ->> 'resent_from_event_id', '') ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (_payload ->> 'resent_from_event_id')::uuid
    else _event_id
  end;
$$;

revoke all on function public.notification_root_event_id(uuid, jsonb) from public;
grant execute on function public.notification_root_event_id(uuid, jsonb)
  to anon, authenticated, service_role;



create or replace function public.notification_center_feed(
  _organization_id uuid,
  _channel text default null,
  _status text default null,
  _read text default null,
  _search text default null,
  _limit int default 25,
  _offset int default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit int := least(greatest(coalesce(_limit, 25), 1), 100);
  v_offset int := greatest(coalesce(_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(_search, '')), '');
  v_pattern text;
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if _organization_id is null then
    raise exception 'notification_center_feed: organization_id is required';
  end if;

  if not (public.is_org_member(_organization_id, 'member') or public.has_role(auth.uid(), 'admin')) then
    raise exception 'notification_center_feed: forbidden';
  end if;

  v_pattern := case when v_search is null then null else '%' || lower(v_search) || '%' end;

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
      e.priority,
      e.payload,
      e.occurred_at,
      e.idempotency_key,
      e.tournament_id,
      public.notification_root_event_id(e.event_id, e.payload) as root_event_id
    from public.notification_deliveries d
    join public.notification_events e on e.event_id = d.event_id
    where e.organization_id = _organization_id
  ),
  latest as (
    select distinct on (a.root_event_id, a.recipient, a.channel) a.*
    from attempts a
    order by a.root_event_id, a.recipient, a.channel, a.created_at desc, a.delivery_id desc
  ),
  base as (
    select
      l.*,
      h.attempt_total,
      h.superseded_count,
      h.first_created_at,
      r.read_count,
      r.total_count
    from latest l
    join lateral (
      select
        count(*) as attempt_total,
        greatest(count(*) - 1, 0) as superseded_count,
        min(a.created_at) as first_created_at
      from attempts a
      where a.root_event_id = l.root_event_id
        and a.recipient = l.recipient
        and a.channel = l.channel
    ) h on true
    left join lateral (
      select
        count(*) filter (where n.read_at is not null) as read_count,
        count(*) as total_count
      from public.app_notifications n
      where l.channel = 'in_app'
        and l.idempotency_key is not null
        and n.dedupe_key like l.idempotency_key || ':%'
    ) r on true
    where (_channel is null or _channel = 'all' or l.channel = _channel)
      and (
        _status is null or _status = 'all'
        or (_status = 'failed' and l.status in ('failed', 'suppressed'))
        or l.status = _status
      )
      and (
        _read is null or _read = 'all'
        or (_read = 'read' and coalesce(r.read_count, 0) > 0)
        or (_read = 'unread' and coalesce(r.read_count, 0) = 0)
      )
      and (
        v_pattern is null
        or lower(coalesce(l.payload ->> 'player_name', '')) like v_pattern
        or lower(coalesce(l.payload ->> 'full_name', '')) like v_pattern
        or lower(coalesce(l.payload ->> 'registration_number', '')) like v_pattern
        or lower(coalesce(l.payload ->> 'tournament_name', '')) like v_pattern
        or lower(coalesce(l.recipient, '')) like v_pattern
        or lower(l.event_name) like v_pattern
      )
  )
  select
    (select count(*) from base),
    coalesce(
      (
        select jsonb_agg(row_to_json(page) order by page.created_at desc)
        from (
          select * from base order by created_at desc, delivery_id desc
          limit v_limit offset v_offset
        ) page
      ),
      '[]'::jsonb
    )
  into v_total, v_items;

  return jsonb_build_object('total', v_total, 'items', v_items, 'limit', v_limit, 'offset', v_offset);
end;
$$;

revoke all on function public.notification_center_feed(uuid, text, text, text, text, int, int) from public;
grant execute on function public.notification_center_feed(uuid, text, text, text, text, int, int)
  to authenticated, service_role;

-- Dashboard aggregates read the same collapsed view, so a delivery that was
-- retried into success is counted once, as a success.

create or replace function public.notification_center_stats(
  _organization_id uuid,
  _days int default 14
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_days int := least(greatest(coalesce(_days, 14), 1), 90);
  v_from timestamptz := now() - make_interval(days => v_days);
  v_result jsonb;
begin
  if _organization_id is null then
    raise exception 'notification_center_stats: organization_id is required';
  end if;

  if not (public.is_org_member(_organization_id, 'member') or public.has_role(auth.uid(), 'admin')) then
    raise exception 'notification_center_stats: forbidden';
  end if;

  with attempts as (
    select
      d.*,
      e.organization_id,
      public.notification_root_event_id(e.event_id, e.payload) as root_event_id
    from public.notification_deliveries d
    join public.notification_events e on e.event_id = d.event_id
    where e.organization_id = _organization_id
      and d.created_at >= v_from
  ),
  scoped as (
    select distinct on (a.root_event_id, a.recipient, a.channel) a.*
    from attempts a
    order by a.root_event_id, a.recipient, a.channel, a.created_at desc, a.delivery_id desc
  )
  select jsonb_build_object(
    'sent_today', (
      select count(*) from scoped
      where created_at >= date_trunc('day', now()) and status = 'sent'
    ),
    'whatsapp_delivered', (
      select count(*) from scoped where channel = 'whatsapp' and status = 'sent'
    ),
    'failed', (
      select count(*) from scoped where status in ('failed', 'suppressed')
    ),
    'total', (select count(*) from scoped),
    'read_count', (
      select count(*) from public.app_notifications n
      where n.organization_id = _organization_id
        and n.read_at is not null
        and n.created_at >= v_from
    ),
    'in_app_total', (
      select count(*) from public.app_notifications n
      where n.organization_id = _organization_id and n.created_at >= v_from
    ),
    'by_day', coalesce((
      select jsonb_agg(row_to_json(t) order by t.day)
      from (
        select date_trunc('day', created_at)::date as day,
               count(*) as total,
               count(*) filter (where status = 'sent') as sent,
               count(*) filter (where status in ('failed', 'suppressed')) as failed
        from scoped
        group by 1
      ) t
    ), '[]'::jsonb),
    'by_channel', coalesce((
      select jsonb_agg(row_to_json(t) order by t.total desc)
      from (
        select channel,
               count(*) as total,
               count(*) filter (where status = 'sent') as sent,
               count(*) filter (where status in ('failed', 'suppressed')) as failed
        from scoped
        group by 1
      ) t
    ), '[]'::jsonb),
    'failure_reasons', coalesce((
      select jsonb_agg(row_to_json(t) order by t.total desc)
      from (
        select coalesce(nullif(btrim(error_message), ''), 'Unknown') as reason,
               count(*) as total
        from scoped
        where status in ('failed', 'suppressed')
        group by 1
        limit 8
      ) t
    ), '[]'::jsonb),
    'days', v_days
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.notification_center_stats(uuid, int) from public;
grant execute on function public.notification_center_stats(uuid, int) to authenticated, service_role;
