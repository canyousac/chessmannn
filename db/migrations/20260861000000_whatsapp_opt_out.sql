-- WhatsApp opt-out / suppression (additive, org-scoped).
--
-- WHY: an inbound "STOP" on the WhatsApp business number must permanently
-- suppress that contact for THAT organization + business number. Nothing here
-- touches the notification outbox, its statuses, the sending pipeline or the
-- registration flow: suppression is a pre-send gate only.
--
-- MULTI-TENANCY: suppression is ALWAYS scoped to (organization_id,
-- whatsapp_phone_number_id, contact_phone_number). An inbound STOP that cannot
-- be attributed to an organization is recorded as unattributed (organization_id
-- is null) for follow-up, but it NEVER suppresses any organization.
--
-- Down:
--   drop function if exists public.whatsapp_contact_opted_out(uuid, text, text);
--   drop function if exists public.whatsapp_record_opt_out(text, text, text, text);
--   drop table if exists public.whatsapp_opt_out_events;
--   drop table if exists public.whatsapp_contact_preferences;

-- 1. Contact preferences (one row per org x business number x contact).

create table if not exists public.whatsapp_contact_preferences (
  id uuid primary key default gen_random_uuid(),
  -- Null ONLY for an unattributed inbound STOP. Such a row is inert: it is
  -- retained for auditing/backfill and is ignored by the suppression gate.
  organization_id uuid references public.organizations(id) on delete cascade,
  -- Stored scope key so the uniqueness target is a plain column list, which is
  -- what ON CONFLICT requires (an expression-index inference on coalesce(...)
  -- is not valid ON CONFLICT syntax).
  organization_scope uuid generated always as (
    coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid)
  ) stored,
  whatsapp_phone_number_id text not null,
  contact_phone_number text not null,
  consent_status text not null default 'UNKNOWN'
    check (consent_status in ('OPTED_IN', 'OPTED_OUT', 'UNKNOWN')),
  opted_out_at timestamptz,
  opt_out_source text check (opt_out_source in ('whatsapp_reply', 'organizer')),
  opt_out_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint whatsapp_contact_preferences_scope_key
    unique (organization_scope, whatsapp_phone_number_id, contact_phone_number)
);

create index if not exists whatsapp_contact_preferences_contact_idx
  on public.whatsapp_contact_preferences (contact_phone_number);

create index if not exists whatsapp_contact_preferences_lookup_idx
  on public.whatsapp_contact_preferences
  (organization_id, whatsapp_phone_number_id, contact_phone_number)
  where organization_id is not null;

drop trigger if exists trg_whatsapp_contact_preferences_updated_at
  on public.whatsapp_contact_preferences;
create trigger trg_whatsapp_contact_preferences_updated_at
  before update on public.whatsapp_contact_preferences
  for each row execute function public.set_updated_at();

grant select on public.whatsapp_contact_preferences to authenticated;
grant all on public.whatsapp_contact_preferences to service_role;

alter table public.whatsapp_contact_preferences enable row level security;

drop policy if exists "whatsapp_contact_preferences_select"
  on public.whatsapp_contact_preferences;
create policy "whatsapp_contact_preferences_select" on public.whatsapp_contact_preferences
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or (organization_id is not null and public.is_org_member(organization_id, 'member'))
  );

-- 2. Audit events (append only). Unattributed STOPs land here with a null
-- organization_id and are visible to platform admins only.

create table if not exists public.whatsapp_opt_out_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  whatsapp_phone_number_id text not null,
  contact_phone_number text not null,
  message_text text,
  matched_keyword text not null,
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_opt_out_events_created_idx
  on public.whatsapp_opt_out_events (created_at desc);

grant select on public.whatsapp_opt_out_events to authenticated;
grant all on public.whatsapp_opt_out_events to service_role;

alter table public.whatsapp_opt_out_events enable row level security;

drop policy if exists "whatsapp_opt_out_events_select" on public.whatsapp_opt_out_events;
create policy "whatsapp_opt_out_events_select" on public.whatsapp_opt_out_events
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or (organization_id is not null and public.is_org_member(organization_id, 'member'))
  );

-- 3. Writer: record an inbound opt-out. Idempotent on the preference row,
-- append-only on the audit table. The caller is Meta, authenticated by HMAC in
-- the route, so EXECUTE is service_role only.

create or replace function public.whatsapp_record_opt_out(
  _phone_number_id text,
  _contact_phone_number text,
  _matched_keyword text,
  _message_text text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_orgs uuid[];
  v_org uuid;
  v_count int := 0;
  v_attributed boolean;
begin
  if _phone_number_id is null or btrim(_phone_number_id) = ''
     or _contact_phone_number is null or btrim(_contact_phone_number) = ''
     or _matched_keyword is null or btrim(_matched_keyword) = '' then
    raise exception 'whatsapp_record_opt_out: missing required argument';
  end if;

  -- Organization resolution: every org that has already sent this contact a
  -- WhatsApp notification. Attribution is per organization, never global.
  select coalesce(array_agg(distinct e.organization_id), '{}'::uuid[])
    into v_orgs
  from public.notification_deliveries d
  join public.notification_events e on e.event_id = d.event_id
  where d.channel = 'whatsapp'
    and (
      d.recipient like '%' || _contact_phone_number
      or e.payload->>'phone' = _contact_phone_number
    );

  v_attributed := array_length(v_orgs, 1) is not null;

  if not v_attributed then
    -- Unattributed: record it, but do NOT suppress anyone. A null-org
    -- preference row is inert (see whatsapp_contact_opted_out).
    v_orgs := array[null::uuid];
  end if;

  foreach v_org in array v_orgs loop
    insert into public.whatsapp_contact_preferences as p (
      organization_id, whatsapp_phone_number_id, contact_phone_number,
      consent_status, opted_out_at, opt_out_source, opt_out_message
    )
    values (
      v_org, _phone_number_id, _contact_phone_number,
      'OPTED_OUT', now(), 'whatsapp_reply', _message_text
    )
    on conflict (organization_scope, whatsapp_phone_number_id, contact_phone_number)
    do update set
      consent_status = 'OPTED_OUT',
      opted_out_at = coalesce(p.opted_out_at, now()),
      opt_out_source = 'whatsapp_reply',
      opt_out_message = coalesce(excluded.opt_out_message, p.opt_out_message),
      updated_at = now();

    insert into public.whatsapp_opt_out_events (
      organization_id, whatsapp_phone_number_id, contact_phone_number,
      message_text, matched_keyword
    )
    values (
      v_org, _phone_number_id, _contact_phone_number, _message_text, _matched_keyword
    );

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object(
    'organizations', case when v_attributed then v_count else 0 end,
    'attributed', v_attributed
  );
end;
$$;

revoke all on function public.whatsapp_record_opt_out(text, text, text, text) from public;
grant execute on function public.whatsapp_record_opt_out(text, text, text, text)
  to service_role;

-- 4. Reader: the suppression gate. Strictly org-scoped: an unattributed
-- (null organization_id) opt-out never suppresses another tenant.

create or replace function public.whatsapp_contact_opted_out(
  _organization_id uuid,
  _phone_number_id text,
  _contact_phone_number text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if _organization_id is null then
    return false;
  end if;

  -- Multi-tenancy: a signed-in caller may only ask about their own org.
  if auth.uid() is not null
     and not public.is_org_member(_organization_id, 'member')
     and not public.has_role(auth.uid(), 'admin') then
    raise exception 'whatsapp_contact_opted_out: forbidden';
  end if;

  return exists (
    select 1
    from public.whatsapp_contact_preferences p
    where p.whatsapp_phone_number_id = _phone_number_id
      and p.contact_phone_number = _contact_phone_number
      and p.consent_status = 'OPTED_OUT'
      and p.organization_id = _organization_id
  );
end;
$$;

revoke all on function public.whatsapp_contact_opted_out(uuid, text, text) from public;
grant execute on function public.whatsapp_contact_opted_out(uuid, text, text)
  to authenticated, service_role;
