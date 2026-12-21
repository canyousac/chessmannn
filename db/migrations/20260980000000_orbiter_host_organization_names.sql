-- Host organization names for cross-organization Orbiter grants.
--
-- The organizations SELECT policy is staff-only, so an Orbiter (who may own a
-- different organization) cannot read the name of the organization that
-- granted them access. This SECURITY DEFINER function returns ONLY id + name,
-- and ONLY for organizations where the caller holds a LIVE Orbiter grant —
-- nothing else about any organization is exposed, and no policy is widened.

create or replace function public.orbiter_host_organization_names()
returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select o.id, o.name
  from public.organizations o
  where exists (
    select 1 from public.orbiter_tournament_access a
    where a.organization_id = o.id
      and a.user_id = auth.uid()
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

revoke all on function public.orbiter_host_organization_names() from public, anon;
grant execute on function public.orbiter_host_organization_names() to authenticated;

-- Rollback:
-- drop function if exists public.orbiter_host_organization_names();
