-- Phase 5.8 — organization channel settings as a server-side delivery gate.
--
-- The notification dispatcher must know which channels an organization allows
-- before it routes a delivery. The publishing path includes the ANONYMOUS
-- public-registration flow, which cannot read public.notification_settings
-- (RLS: organizer-only). This adds one narrow SECURITY DEFINER reader that
-- returns ONLY the three boolean channel flags for a given organization —
-- no PII, no other settings column.
--
-- Nothing is written and no existing table, policy or function changes.
--
-- Down:
--   drop function if exists public.notification_channel_settings(uuid);

create or replace function public.notification_channel_settings(_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'organization_id', _organization_id,
    'in_app_enabled', coalesce(s.in_app_enabled, true),
    'whatsapp_enabled', coalesce(s.whatsapp_enabled, true),
    'email_enabled', coalesce(s.email_enabled, false)
  )
  from (select _organization_id as id) o
  left join public.notification_settings s on s.organization_id = o.id;
$$;

revoke all on function public.notification_channel_settings(uuid) from public;
grant execute on function public.notification_channel_settings(uuid)
  to anon, authenticated, service_role;
