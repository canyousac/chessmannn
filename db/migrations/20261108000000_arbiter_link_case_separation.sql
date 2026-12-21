-- REVIEW ONLY. Do not apply to any live database without explicit approval.
-- Requires 20261107000000. Separates the cases that all used to surface as
-- "This account is already associated with another Arbiter record":
--   * retired records kept their contact email and blocked any reuse of it;
--   * the target account already holding its own active record here;
--   * a genuinely different Arbiter here using the same contact email.
-- Staff roles, other academies, Auth accounts, record IDs and grants are never changed.
begin;

-- Retired records keep their contact row (history) but stop reserving the address.
create function public.academy_release_retired_contact(_org_id uuid,_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.academy_orbiter_contacts c set email='retired+'||c.user_id::text||'@invalid.local',updated_at=now()
    from public.academy_arbiter_records r
    where c.organization_id=_org_id and c.email=lower(btrim(_email))
      and r.organization_id=c.organization_id and r.id=c.user_id and r.retired_at is not null;
end $$;
revoke all on function public.academy_release_retired_contact(uuid,text) from public,anon,authenticated;

create or replace function public.academy_edit_arbiter_record(_org_id uuid,_record_id uuid,_email text,_display_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _r public.academy_arbiter_records; _target uuid; _matches int; _normalized text:=lower(btrim(_email));
  _changed boolean; _old_email text; _existing uuid; _staff_role text;
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text,0));
  select * into _r from public.academy_arbiter_records where organization_id=_org_id and id=_record_id for update;
  if _r.id is null or _r.retired_at is not null then raise exception 'Arbiter record unavailable' using errcode='42501'; end if;
  if _normalized is null or length(_normalized)>254 or _normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'
    or length(coalesce(_display_name,''))>120 then raise exception 'Enter valid Arbiter details' using errcode='22023'; end if;
  select count(*),min(id::text)::uuid into _matches,_target from auth.users where lower(btrim(email))=_normalized;
  if _matches>1 then raise exception 'More than one account matches this email' using errcode='23505',hint='ambiguous_identity'; end if;
  if exists(select 1 from public.academy_orbiter_invites where organization_id=_org_id
    and status='pending' and lower(btrim(email))=_normalized) then
    raise exception 'This email has a pending invitation' using errcode='23505',hint='pending_invite'; end if;
  if _target is not null then
    select id into _existing from public.academy_arbiter_records where organization_id=_org_id
      and id<>_record_id and auth_user_id=_target;
    if _existing is not null then
      raise exception 'This account already has its own Arbiter record in this academy. Open that Arbiter to change its assignments.'
        using errcode='23505',hint='existing_record',detail=_existing::text; end if;
  end if;
  -- Retired records keep their history but no longer reserve an email.
  if exists(select 1 from public.academy_orbiter_contacts c join public.academy_arbiter_records r
      on r.organization_id=c.organization_id and r.id=c.user_id
    where c.organization_id=_org_id and c.user_id<>_record_id and c.email=_normalized and r.retired_at is null) then
    raise exception 'Another Arbiter in this academy already uses this email' using errcode='23505',hint='contact_conflict'; end if;
  -- Free the address held by retired records so the unique contact email stays valid.
  perform public.academy_release_retired_contact(_org_id,_normalized);
  select coalesce(c.email,u.email) into _old_email from public.academy_arbiter_records r
    left join public.academy_orbiter_contacts c on c.organization_id=r.organization_id and c.user_id=r.id
    left join auth.users u on u.id=r.auth_user_id where r.organization_id=_org_id and r.id=_record_id;
  _changed:=_old_email is distinct from _normalized;
  if _target is not null then
    select role::text into _staff_role from public.organization_members where organization_id=_org_id
      and user_id=_target and role<>'orbiter';
  end if;
  if _target is not null and _target is distinct from _r.auth_user_id then
    update public.academy_arbiter_records set auth_user_id=_target,must_change_password=false,updated_at=now()
      where organization_id=_org_id and id=_record_id;
    perform public.academy_record_audit_event(_org_id,'orbiter_details_updated',_record_id,null,'arbiter_record',_record_id,
      jsonb_build_object('association_changed',true,'previous_auth_user_id',_r.auth_user_id,'auth_user_id',_target,
        'record_id',_record_id,'staff_role_preserved',_staff_role));
  end if;
  insert into public.academy_orbiter_contacts(organization_id,user_id,email,display_name)
    values(_org_id,_record_id,_normalized,nullif(btrim(_display_name),''))
    on conflict(organization_id,user_id) do update set email=excluded.email,display_name=excluded.display_name,
      revision=academy_orbiter_contacts.revision+case when academy_orbiter_contacts.email is distinct from excluded.email
        or academy_orbiter_contacts.display_name is distinct from excluded.display_name then 1 else 0 end,updated_at=now();
  perform public.academy_record_audit_event(_org_id,'orbiter_details_updated',_record_id,null,'arbiter_record',_record_id,
    jsonb_build_object('record_id',_record_id,'email',_normalized,'account_unchanged',_target is null or _target=_r.auth_user_id));
  return jsonb_build_object('email',_normalized,'displayName',nullif(btrim(_display_name),''),'emailChanged',_changed,
    'associated',_target is not null and _target is distinct from _r.auth_user_id,'recordId',_record_id,
    'staffRole',_staff_role,'conflict',null);
end $$;
revoke all on function public.academy_edit_arbiter_record(uuid,uuid,text,text) from public,anon;
grant execute on function public.academy_edit_arbiter_record(uuid,uuid,text,text) to authenticated;

create or replace function public.academy_link_orbiter_existing_account(_org_id uuid,_source_user_id uuid,_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _name text; _n int; _target uuid; _existing uuid; _current uuid; _result jsonb;
  _normalized text:=lower(btrim(_email));
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text,0));
  select auth_user_id into _current from public.academy_arbiter_records where organization_id=_org_id
    and id=_source_user_id and retired_at is null;
  if not found then raise exception 'This person is not an Arbiter of your academy' using errcode='42501'; end if;
  select count(*),min(id::text)::uuid into _n,_target from auth.users where lower(btrim(email))=_normalized;
  if _n=0 then return jsonb_build_object('state','no_account'); end if;
  if _n>1 then raise exception 'More than one account matches this email' using errcode='23505',hint='ambiguous_identity'; end if;
  if _target=_current then return jsonb_build_object('state','same_account','userId',_source_user_id); end if;
  select id into _existing from public.academy_arbiter_records where organization_id=_org_id
    and auth_user_id=_target and id<>_source_user_id;
  if _existing is not null then
    return jsonb_build_object('state','existing_record','userId',_source_user_id,'recordId',_existing);
  end if;
  select display_name into _name from public.academy_orbiter_contacts where organization_id=_org_id and user_id=_source_user_id;
  _result:=public.academy_edit_arbiter_record(_org_id,_source_user_id,_normalized,_name);
  return jsonb_build_object('state','linked','userId',_source_user_id,'added',0,'skipped',0,
    'staffRole',_result->'staffRole');
end $$;
revoke all on function public.academy_link_orbiter_existing_account(uuid,uuid,text) from public,anon;
grant execute on function public.academy_link_orbiter_existing_account(uuid,uuid,text) to authenticated,service_role;

-- Create flow: same release step before the existing provisioning rules run.
alter function public.academy_provision_orbiter(uuid,uuid,text,text,jsonb,boolean) rename to academy_provision_orbiter_core;
revoke all on function public.academy_provision_orbiter_core(uuid,uuid,text,text,jsonb,boolean) from public,anon,authenticated;
create function public.academy_provision_orbiter(
  _org_id uuid,_user_id uuid,_email text,_display_name text default null,
  _assignments jsonb default '[]'::jsonb,_must_change_password boolean default true
) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text,0));
  perform public.academy_release_retired_contact(_org_id,_email);
  return public.academy_provision_orbiter_core(_org_id,_user_id,_email,_display_name,_assignments,_must_change_password);
end $$;
revoke all on function public.academy_provision_orbiter(uuid,uuid,text,text,jsonb,boolean) from public,anon;
grant execute on function public.academy_provision_orbiter(uuid,uuid,text,text,jsonb,boolean) to authenticated;

commit;
