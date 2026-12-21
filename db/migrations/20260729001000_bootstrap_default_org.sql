-- Migration: 0010 - bootstrap_default_org RPC
-- Purpose: SECURITY DEFINER bootstrap for a caller's first organization and
-- owner-membership. RLS blocks a user from inserting their own row into
-- organization_members because the insert policy requires an existing admin;
-- a brand-new org has no admins. This function is the only privileged path.
-- See docs/architecture/adr/0008-deferred-auth-shim.md.
-- Reversible: yes (drop function).

create or replace function public.bootstrap_default_org(_name text default null)
returns table (organization_id uuid, name text, kind public.org_kind, role public.org_role)
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _org_id uuid;
  _org_name text;
  _org_kind public.org_kind;
  _member_role public.org_role;
begin
  if _uid is null then
    raise exception 'bootstrap_default_org: not authenticated';
  end if;

  select m.organization_id, o.name, o.kind, m.role
    into _org_id, _org_name, _org_kind, _member_role
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  where m.user_id = _uid
  order by m.created_at asc
  limit 1;

  if _org_id is not null then
    return query select _org_id, _org_name, _org_kind, _member_role;
    return;
  end if;

  insert into public.organizations (name, kind, owner_id)
  values (coalesce(nullif(trim(_name), ''), 'My Organization'), 'club', _uid)
  returning id, organizations.name, organizations.kind
    into _org_id, _org_name, _org_kind;

  insert into public.organization_members (organization_id, user_id, role)
  values (_org_id, _uid, 'owner');

  return query select _org_id, _org_name, _org_kind, 'owner'::public.org_role;
end;
$$;

revoke all on function public.bootstrap_default_org(text) from public;
grant execute on function public.bootstrap_default_org(text) to authenticated;

-- Down:
-- drop function public.bootstrap_default_org(text);
