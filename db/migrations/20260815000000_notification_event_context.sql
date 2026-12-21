-- Phase 5.2 — notification event context (additive, read-only).
--
-- The notification wiring needs the tenant identifiers for a registration the
-- anonymous submit path never returns. This adds ONE stable, read-only lookup
-- keyed by the registration's own unguessable public token. It returns
-- identifiers and timestamps only — no PII — and changes no existing function,
-- table, policy or workflow.
--
-- Down:
--   drop function if exists public.public_registration_notification_context(text);

create or replace function public.public_registration_notification_context(_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.registrations%rowtype;
begin
  if _token is null or char_length(_token) < 24 or char_length(_token) > 64 then
    return null;
  end if;

  select * into r from public.registrations where public_token = _token;
  if not found or r.deleted_at is not null then
    return null;
  end if;

  return jsonb_build_object(
    'registration_id', r.id,
    'organization_id', r.organization_id,
    'tournament_id', r.tournament_id,
    'registration_number', r.registration_number,
    'status', r.status,
    'submitted_at', r.submitted_at
  );
end;
$$;

revoke all on function public.public_registration_notification_context(text) from public;
grant execute on function public.public_registration_notification_context(text)
  to anon, authenticated, service_role;
