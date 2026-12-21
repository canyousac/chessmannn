-- Phase 5.3 — persistent notification outbox (additive).
--
-- Replaces the in-memory delivery log with durable storage. Two generic tables
-- plus three SECURITY DEFINER writers. The schema is channel agnostic: channel
-- and status are text with checks, payload/error are jsonb, so Phase 5.4+
-- (WhatsApp, Email, In-App) add no columns.
--
-- No existing table, function, policy or workflow is changed.
--
-- Down:
--   drop function if exists public.notification_outbox_record_delivery(uuid, uuid, text, text, text, int, text, jsonb);
--   drop function if exists public.notification_outbox_record_event(uuid, text, uuid, uuid, jsonb, text, text, jsonb, text[], timestamptz);
--   drop function if exists public.notification_outbox_has_event(text);
--   drop table if exists public.notification_deliveries;
--   drop table if exists public.notification_events;

-- 1. Notification events (the outbox head).

create table if not exists public.notification_events (
  event_id uuid primary key,
  event_name text not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  recipient_ids text[] not null default '{}'::text[],
  channels text[] not null default '{}'::text[],
  idempotency_key text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create unique index if not exists notification_events_idempotency_key_uidx
  on public.notification_events (idempotency_key)
  where idempotency_key is not null;

create index if not exists notification_events_org_created_idx
  on public.notification_events (organization_id, created_at desc);

create index if not exists notification_events_tournament_idx
  on public.notification_events (tournament_id)
  where tournament_id is not null;

grant select on public.notification_events to authenticated;
grant all on public.notification_events to service_role;

alter table public.notification_events enable row level security;

drop policy if exists "notification_events_select" on public.notification_events;
create policy "notification_events_select" on public.notification_events
  for select to authenticated
  using (
    public.is_org_member(organization_id, 'member')
    or public.has_role(auth.uid(), 'admin')
  );

-- 2. Notification deliveries (one row per event x recipient x channel).

create table if not exists public.notification_deliveries (
  delivery_id uuid primary key,
  event_id uuid not null references public.notification_events(event_id) on delete cascade,
  recipient text not null,
  channel text not null,
  status text not null default 'pending'
    check (status in ('pending', 'routed', 'sent', 'failed', 'skipped', 'suppressed')),
  attempt_count int not null default 0 check (attempt_count >= 0),
  last_attempt_at timestamptz,
  next_retry_at timestamptz,
  error_message text,
  provider_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists notification_deliveries_event_idx
  on public.notification_deliveries (event_id);

create index if not exists notification_deliveries_status_idx
  on public.notification_deliveries (status, next_retry_at);

drop trigger if exists trg_notification_deliveries_updated_at on public.notification_deliveries;
create trigger trg_notification_deliveries_updated_at
  before update on public.notification_deliveries
  for each row execute function public.set_updated_at();

grant select on public.notification_deliveries to authenticated;
grant all on public.notification_deliveries to service_role;

alter table public.notification_deliveries enable row level security;

drop policy if exists "notification_deliveries_select" on public.notification_deliveries;
create policy "notification_deliveries_select" on public.notification_deliveries
  for select to authenticated
  using (
    exists (
      select 1
      from public.notification_events e
      where e.event_id = notification_deliveries.event_id
        and (
          public.is_org_member(e.organization_id, 'member')
          or public.has_role(auth.uid(), 'admin')
        )
    )
  );

-- 3. Writers. All writes go through SECURITY DEFINER functions so no client
-- role ever holds INSERT on the outbox. The anonymous public-registration path
-- must be able to record its own event, so anon is granted execute; the
-- functions accept identifiers and payloads only and never read other rows.

create or replace function public.notification_outbox_has_event(_idempotency_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.notification_events
    where idempotency_key = _idempotency_key
  );
$$;

create or replace function public.notification_outbox_record_event(
  _event_id uuid,
  _event_name text,
  _organization_id uuid,
  _tournament_id uuid,
  _payload jsonb,
  _priority text,
  _idempotency_key text,
  _recipient_ids text[],
  _channels text[],
  _occurred_at timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_event_id uuid;
  v_inserted boolean := false;
begin
  if _event_id is null or _event_name is null or _organization_id is null then
    raise exception 'notification_outbox_record_event: missing required argument';
  end if;

  insert into public.notification_events (
    event_id, event_name, organization_id, tournament_id, payload, priority,
    recipient_ids, channels, idempotency_key, occurred_at
  )
  values (
    _event_id,
    _event_name,
    _organization_id,
    _tournament_id,
    coalesce(_payload, '{}'::jsonb),
    coalesce(_priority, 'normal'),
    coalesce(_recipient_ids, '{}'::text[]),
    coalesce(_channels, '{}'::text[]),
    _idempotency_key,
    coalesce(_occurred_at, now())
  )
  on conflict do nothing
  returning event_id into v_event_id;

  if v_event_id is not null then
    v_inserted := true;
  elsif _idempotency_key is not null then
    select event_id into v_event_id
    from public.notification_events
    where idempotency_key = _idempotency_key;
  else
    select event_id into v_event_id
    from public.notification_events
    where event_id = _event_id;
  end if;

  return jsonb_build_object('event_id', v_event_id, 'inserted', v_inserted);
end;
$$;

create or replace function public.notification_outbox_record_delivery(
  _delivery_id uuid,
  _event_id uuid,
  _recipient text,
  _channel text,
  _status text,
  _attempt_count int,
  _error_message text,
  _provider_message_id text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if _delivery_id is null or _event_id is null or _recipient is null or _channel is null then
    raise exception 'notification_outbox_record_delivery: missing required argument';
  end if;

  insert into public.notification_deliveries (
    delivery_id, event_id, recipient, channel, status, attempt_count,
    last_attempt_at, error_message, provider_message_id
  )
  values (
    _delivery_id,
    _event_id,
    _recipient,
    _channel,
    coalesce(_status, 'pending'),
    coalesce(_attempt_count, 0),
    case when coalesce(_attempt_count, 0) > 0 then now() else null end,
    _error_message,
    _provider_message_id
  )
  on conflict (delivery_id) do update
    set status = excluded.status,
        attempt_count = excluded.attempt_count,
        last_attempt_at = excluded.last_attempt_at,
        error_message = excluded.error_message,
        provider_message_id = excluded.provider_message_id
  returning delivery_id into v_id;

  return v_id;
end;
$$;

revoke all on function public.notification_outbox_has_event(text) from public;
revoke all on function public.notification_outbox_record_event(
  uuid, text, uuid, uuid, jsonb, text, text, text[], text[], timestamptz
) from public;
revoke all on function public.notification_outbox_record_delivery(
  uuid, uuid, text, text, text, int, text, text
) from public;

grant execute on function public.notification_outbox_has_event(text) to anon, authenticated, service_role;
grant execute on function public.notification_outbox_record_event(
  uuid, text, uuid, uuid, jsonb, text, text, text[], text[], timestamptz
) to anon, authenticated, service_role;
grant execute on function public.notification_outbox_record_delivery(
  uuid, uuid, text, text, text, int, text, text
) to anon, authenticated, service_role;
