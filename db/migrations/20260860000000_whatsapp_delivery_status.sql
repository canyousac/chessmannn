-- Phase 5.8 — WhatsApp provider delivery status (observability only, additive).
--
-- WHY: `notification_deliveries.status` records what the APPLICATION did
-- (pending | routed | sent | failed | skipped | suppressed). `sent` only means
-- Meta accepted the API call and returned a WAMID. Meta's real terminal
-- outcome (delivered / read / failed + error code) arrives later, by webhook.
--
-- This migration adds a SEPARATE provider-status log. It does NOT touch the
-- existing enum/check, the existing outbox tables' columns, the existing
-- writers, or any workflow. Backward compatible by construction.
--
-- Down:
--   drop function if exists public.whatsapp_record_delivery_status(
--     text, text, text, timestamptz, int, text, text, text, text, jsonb);
--   drop table if exists public.whatsapp_delivery_statuses;

create table if not exists public.whatsapp_delivery_statuses (
  id uuid primary key default gen_random_uuid(),
  -- Meta message id (statuses[].id) — the correlation key with
  -- notification_deliveries.provider_message_id.
  wamid text not null,
  -- Provider vocabulary, deliberately NOT the application DeliveryStatus enum.
  provider_status text not null
    check (provider_status in ('sent', 'delivered', 'read', 'failed', 'deleted', 'warning')),
  recipient_id text,
  status_at timestamptz,
  error_code int,
  error_title text,
  error_message text,
  error_details text,
  conversation_id text,
  pricing_category text,
  -- Best-effort correlation, resolved at write time. Null when the WAMID does
  -- not (yet) match a known delivery row.
  delivery_id uuid references public.notification_deliveries(delivery_id) on delete set null,
  received_at timestamptz not null default now()
);

-- Idempotency: Meta retries webhook deliveries. One row per (wamid, status).
create unique index if not exists whatsapp_delivery_statuses_wamid_status_uidx
  on public.whatsapp_delivery_statuses (wamid, provider_status);

create index if not exists whatsapp_delivery_statuses_delivery_idx
  on public.whatsapp_delivery_statuses (delivery_id);

create index if not exists whatsapp_delivery_statuses_received_idx
  on public.whatsapp_delivery_statuses (received_at desc);

grant select on public.whatsapp_delivery_statuses to authenticated;
grant all on public.whatsapp_delivery_statuses to service_role;

alter table public.whatsapp_delivery_statuses enable row level security;

-- Readable by anyone who can already read the correlated delivery, plus admins.
drop policy if exists "whatsapp_delivery_statuses_select" on public.whatsapp_delivery_statuses;
create policy "whatsapp_delivery_statuses_select" on public.whatsapp_delivery_statuses
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or exists (
      select 1
      from public.notification_deliveries d
      join public.notification_events e on e.event_id = d.event_id
      where d.delivery_id = whatsapp_delivery_statuses.delivery_id
        and public.is_org_member(e.organization_id, 'member')
    )
  );

-- Writer. SECURITY DEFINER, EXECUTE for service_role only: the caller is Meta,
-- authenticated by HMAC in the route, which then uses the service role client.
create or replace function public.whatsapp_record_delivery_status(
  _wamid text,
  _provider_status text,
  _recipient_id text default null,
  _status_at timestamptz default null,
  _error_code int default null,
  _error_title text default null,
  _error_message text default null,
  _error_details text default null,
  _conversation_id text default null,
  _pricing_category text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_delivery_id uuid;
  v_id uuid;
  v_inserted boolean := false;
begin
  if _wamid is null or btrim(_wamid) = '' or _provider_status is null then
    raise exception 'whatsapp_record_delivery_status: missing required argument';
  end if;

  select d.delivery_id into v_delivery_id
  from public.notification_deliveries d
  where d.provider_message_id = _wamid
  order by d.created_at desc
  limit 1;

  insert into public.whatsapp_delivery_statuses (
    wamid, provider_status, recipient_id, status_at, error_code, error_title,
    error_message, error_details, conversation_id, pricing_category, delivery_id
  )
  values (
    _wamid, _provider_status, _recipient_id, _status_at, _error_code, _error_title,
    _error_message, _error_details, _conversation_id, _pricing_category, v_delivery_id
  )
  on conflict (wamid, provider_status) do nothing
  returning id into v_id;

  if v_id is not null then
    v_inserted := true;
  else
    select s.id into v_id
    from public.whatsapp_delivery_statuses s
    where s.wamid = _wamid and s.provider_status = _provider_status;
  end if;

  return jsonb_build_object(
    'id', v_id,
    'inserted', v_inserted,
    'delivery_id', v_delivery_id
  );
end;
$$;

revoke all on function public.whatsapp_record_delivery_status(
  text, text, text, timestamptz, int, text, text, text, text, text
) from public;

grant execute on function public.whatsapp_record_delivery_status(
  text, text, text, timestamptz, int, text, text, text, text, text
) to service_role;
