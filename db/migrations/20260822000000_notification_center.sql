-- Phase 5.7 — Notification Center (additive).
--
-- Read surfaces over the existing Phase 5.3 outbox (notification_events /
-- notification_deliveries) plus one organization-level settings table. No
-- existing table, function, policy or workflow is changed. Resend re-publishes
-- through the ordinary notification service, so it needs no new writer.
--
-- Down:
--   drop function if exists public.notification_center_stats(uuid, int);
--   drop function if exists public.notification_center_feed(uuid, text, text, text, text, int, int);
--   drop table if exists public.notification_settings;

-- 1. Organization notification settings.

create table if not exists public.notification_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  whatsapp_enabled boolean not null default true,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  default_channels text[] not null default array['in_app', 'whatsapp']::text[],
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

drop trigger if exists trg_notification_settings_updated_at on public.notification_settings;
create trigger trg_notification_settings_updated_at
  before update on public.notification_settings
  for each row execute function public.set_updated_at();

grant select, insert, update on public.notification_settings to authenticated;
grant all on public.notification_settings to service_role;

alter table public.notification_settings enable row level security;

drop policy if exists "notification_settings_select" on public.notification_settings;
create policy "notification_settings_select" on public.notification_settings
  for select to authenticated
  using (
    public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "notification_settings_insert" on public.notification_settings;
create policy "notification_settings_insert" on public.notification_settings
  for insert to authenticated
  with check (
    public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "notification_settings_update" on public.notification_settings;
create policy "notification_settings_update" on public.notification_settings
  for update to authenticated
  using (
    public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin')
  )
  with check (
    public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin')
  );

-- 2. Delivery history feed.
--
-- One row per delivery (event x recipient x channel) decorated with the event
-- context the organizer searches by. In-app read state is resolved through the
-- inbox dedupe key, which the in-app channel derives from the event's
-- idempotency key, so no foreign key is added to app_notifications.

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

  with base as (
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
      r.read_count,
      r.total_count
    from public.notification_deliveries d
    join public.notification_events e on e.event_id = d.event_id
    left join lateral (
      select
        count(*) filter (where n.read_at is not null) as read_count,
        count(*) as total_count
      from public.app_notifications n
      where d.channel = 'in_app'
        and e.idempotency_key is not null
        and n.dedupe_key like e.idempotency_key || ':%'
    ) r on true
    where e.organization_id = _organization_id
      and (_channel is null or _channel = 'all' or d.channel = _channel)
      and (
        _status is null or _status = 'all'
        or (_status = 'failed' and d.status in ('failed', 'suppressed'))
        or d.status = _status
      )
      and (
        _read is null or _read = 'all'
        or (_read = 'read' and coalesce(r.read_count, 0) > 0)
        or (_read = 'unread' and coalesce(r.read_count, 0) = 0)
      )
      and (
        v_pattern is null
        or lower(coalesce(e.payload ->> 'player_name', '')) like v_pattern
        or lower(coalesce(e.payload ->> 'full_name', '')) like v_pattern
        or lower(coalesce(e.payload ->> 'registration_number', '')) like v_pattern
        or lower(coalesce(e.payload ->> 'tournament_name', '')) like v_pattern
        or lower(coalesce(d.recipient, '')) like v_pattern
        or lower(e.event_name) like v_pattern
      )
  )
  select
    (select count(*) from base),
    coalesce(
      (
        select jsonb_agg(row_to_json(page) order by page.created_at desc)
        from (
          select * from base order by created_at desc limit v_limit offset v_offset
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

-- 3. Delivery dashboard aggregates.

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

  with scoped as (
    select d.*, e.organization_id
    from public.notification_deliveries d
    join public.notification_events e on e.event_id = d.event_id
    where e.organization_id = _organization_id
      and d.created_at >= v_from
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
