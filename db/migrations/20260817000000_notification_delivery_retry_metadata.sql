-- Phase 5.4 — delivery retry metadata on the outbox writer (additive).
--
-- The WhatsApp provider records real attempts, so the writer now accepts
-- last_attempt_at and next_retry_at. Columns already exist (Phase 5.3); only
-- the writer signature grows. No table, policy or workflow changes.
--
-- Down:
--   drop function if exists public.notification_outbox_record_delivery(uuid, uuid, text, text, text, int, text, text, timestamptz, timestamptz);
--   -- then re-create the 8-argument version from 20260816000000_notification_outbox.sql

drop function if exists public.notification_outbox_record_delivery(
  uuid, uuid, text, text, text, int, text, text
);

create or replace function public.notification_outbox_record_delivery(
  _delivery_id uuid,
  _event_id uuid,
  _recipient text,
  _channel text,
  _status text,
  _attempt_count int,
  _error_message text,
  _provider_message_id text,
  _last_attempt_at timestamptz default null,
  _next_retry_at timestamptz default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_last_attempt timestamptz;
begin
  if _delivery_id is null or _event_id is null or _recipient is null or _channel is null then
    raise exception 'notification_outbox_record_delivery: missing required argument';
  end if;

  v_last_attempt := coalesce(
    _last_attempt_at,
    case when coalesce(_attempt_count, 0) > 0 then now() else null end
  );

  insert into public.notification_deliveries (
    delivery_id, event_id, recipient, channel, status, attempt_count,
    last_attempt_at, next_retry_at, error_message, provider_message_id
  )
  values (
    _delivery_id,
    _event_id,
    _recipient,
    _channel,
    coalesce(_status, 'pending'),
    coalesce(_attempt_count, 0),
    v_last_attempt,
    _next_retry_at,
    _error_message,
    _provider_message_id
  )
  on conflict (delivery_id) do update
    set status = excluded.status,
        attempt_count = excluded.attempt_count,
        last_attempt_at = excluded.last_attempt_at,
        next_retry_at = excluded.next_retry_at,
        error_message = excluded.error_message,
        provider_message_id = excluded.provider_message_id
  returning delivery_id into v_id;

  return v_id;
end;
$$;

revoke all on function public.notification_outbox_record_delivery(
  uuid, uuid, text, text, text, int, text, text, timestamptz, timestamptz
) from public;

grant execute on function public.notification_outbox_record_delivery(
  uuid, uuid, text, text, text, int, text, text, timestamptz, timestamptz
) to anon, authenticated, service_role;
