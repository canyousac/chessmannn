-- Phase 5.5 — in-app notification inbox (additive).
--
-- One channel-neutral table plus a SECURITY DEFINER writer. The InApp channel
-- (src/lib/notifications/inApp) calls the writer; it fans one notification
-- event out to every member of the owning organization. No existing table,
-- function, policy or workflow is changed.
--
-- Down:
--   drop function if exists public.app_notification_publish(text, text, uuid, uuid, text, text, text, text, text, jsonb);
--   drop table if exists public.app_notifications;

create table if not exists public.app_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  event_type text not null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  title text not null,
  body text not null default '',
  deep_link text,
  metadata jsonb not null default '{}'::jsonb,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists app_notifications_recipient_dedupe_uidx
  on public.app_notifications (recipient_id, dedupe_key)
  where dedupe_key is not null;

create index if not exists app_notifications_recipient_created_idx
  on public.app_notifications (recipient_id, created_at desc);

create index if not exists app_notifications_recipient_unread_idx
  on public.app_notifications (recipient_id)
  where read_at is null;

grant select, update on public.app_notifications to authenticated;
grant all on public.app_notifications to service_role;

alter table public.app_notifications enable row level security;

drop policy if exists "app_notifications_select_own" on public.app_notifications;
create policy "app_notifications_select_own" on public.app_notifications
  for select to authenticated
  using (recipient_id = auth.uid());

-- Read-state only: recipients may flip read_at on their own rows.
drop policy if exists "app_notifications_update_own" on public.app_notifications;
create policy "app_notifications_update_own" on public.app_notifications
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- Writer. No client role holds INSERT: the anonymous public-registration path
-- must be able to notify organizers, so anon may execute this function, which
-- only ever inserts rows addressed to members of the given organization.
create or replace function public.app_notification_publish(
  _event_type text,
  _dedupe_key text,
  _organization_id uuid,
  _tournament_id uuid,
  _priority text,
  _title text,
  _body text,
  _deep_link_tab text,
  _deep_link_ref text,
  _metadata jsonb default '{}'::jsonb
)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_slug text;
  v_link text;
  v_count integer := 0;
begin
  if _event_type is null or _organization_id is null or _title is null then
    raise exception 'app_notification_publish: missing required argument';
  end if;

  if _tournament_id is not null then
    select slug into v_slug from public.tournaments where id = _tournament_id;
  end if;

  if v_slug is not null then
    v_link := '/tournaments/' || v_slug || '/registration?tab=' ||
      coalesce(nullif(_deep_link_tab, ''), 'overview') ||
      case
        when coalesce(_deep_link_ref, '') <> '' then '&ref=' || _deep_link_ref
        else ''
      end;
  else
    v_link := '/tournaments';
  end if;

  insert into public.app_notifications (
    recipient_id, organization_id, tournament_id, event_type, priority,
    title, body, deep_link, metadata, dedupe_key
  )
  select
    m.user_id,
    _organization_id,
    _tournament_id,
    _event_type,
    coalesce(_priority, 'normal'),
    _title,
    coalesce(_body, ''),
    v_link,
    coalesce(_metadata, '{}'::jsonb),
    case when _dedupe_key is null then null else _dedupe_key || ':' || m.user_id::text end
  from public.organization_members m
  where m.organization_id = _organization_id
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.app_notification_publish(
  text, text, uuid, uuid, text, text, text, text, text, jsonb
) from public;

grant execute on function public.app_notification_publish(
  text, text, uuid, uuid, text, text, text, text, text, jsonb
) to anon, authenticated, service_role;

-- Realtime: recipients get new rows pushed instead of polling.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.app_notifications;
    exception
      when duplicate_object then null;
    end;
  end if;
end;
$$;
