-- Correct homepage listing authorization without changing academy membership data.
-- This is a forward migration; it has intentionally not been applied.

begin;

create or replace function public.academy_request_homepage_listing(_tournament_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  _academy_id uuid;
  _owner_id uuid;
  _membership_role public.org_role;
  _submission_id uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  select t.organization_id, o.owner_id
    into _academy_id, _owner_id
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
   where t.id = _tournament_id
     and o.kind::text = 'academy';

  if not found then
    raise exception using errcode = 'P0001', message = 'tournament_not_eligible';
  end if;

  -- organizations.owner_id is the canonical ownership relation. Owners retain
  -- access even if a legacy account lacks a corresponding member row.
  if _owner_id is distinct from auth.uid() then
    select m.role
      into _membership_role
      from public.organization_members m
     where m.organization_id = _academy_id
       and m.user_id = auth.uid()
       and m.status = 'active'
     limit 1;

    if _membership_role is null then
      if exists (
        select 1
          from public.organizations other_academy
         where other_academy.kind::text = 'academy'
           and (
             other_academy.owner_id = auth.uid()
             or exists (
               select 1
                 from public.organization_members m
                where m.organization_id = other_academy.id
                  and m.user_id = auth.uid()
                  and m.status = 'active'
             )
           )
      ) then
        raise exception using errcode = '42501', message = 'tournament_belongs_to_another_academy';
      end if;
      raise exception using errcode = '42501', message = 'no_active_academy_membership';
    end if;

    -- Preserve the existing minimum-member permission boundary. The current
    -- role enum is owner/admin/member; no browser-supplied academy ID is trusted.
    if _membership_role not in ('owner', 'admin', 'member') then
      raise exception using errcode = '42501', message = 'insufficient_academy_permission';
    end if;
  end if;

  insert into public.tournament_homepage_submissions(tournament_id, academy_id, requested_by)
  values (_tournament_id, _academy_id, auth.uid())
  on conflict (tournament_id) where status in ('pending','changes_requested','approved') do nothing
  returning id into _submission_id;

  if _submission_id is null then
    raise exception using errcode = 'P0001', message = 'active_submission_exists';
  end if;

  perform public.homepage_listing_append_history(_submission_id, 'submitted', auth.uid(), '{}'::jsonb);
  return _submission_id;
end;
$$;

revoke all on function public.academy_request_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_request_homepage_listing(uuid) to authenticated;

commit;
