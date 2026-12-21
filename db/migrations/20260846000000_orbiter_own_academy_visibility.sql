-- Migration: orbiter can read the identity row of the academy they belong to.
-- Purpose: the organizations SELECT policy is staff-only
-- (`is_org_member(id, 'member')`, which intentionally excludes orbiters), so an
-- orbiter could not read the name/logo of their OWN academy. Application code no
-- longer inner-joins organizations, but the workspace header still needs the
-- academy name. This grants read access to exactly one row: the academy where
-- the caller holds an ACTIVE orbiter membership. It does NOT make orbiters
-- academy members: is_org_member(..., 'member'|'admin'|'owner') is unchanged,
-- so settings, staff, payment and registration administration stay closed.
-- Reversible: yes (drop policy).

drop policy if exists "organizations_select_orbiter" on public.organizations;
create policy "organizations_select_orbiter" on public.organizations for select to authenticated
  using (public.is_org_member(id, 'orbiter'));

-- Down:
-- drop policy "organizations_select_orbiter" on public.organizations;
