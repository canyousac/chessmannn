-- REVIEW ONLY. Do not apply to any live database without explicit approval.
-- Requires 20261105000000 and 20261106000000, plus existing event-aware access RPCs.
-- Stable legacy IDs become academy-owned identities; Auth association is separate.
-- Existing assignment IDs, permissions, expiry/revocations and audit subjects stay intact.
begin;

create table public.academy_arbiter_records (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  auth_user_id uuid references auth.users(id) on delete set null,
  status public.member_status not null default 'active',
  must_change_password boolean not null default false,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, id),
  unique (organization_id, auth_user_id)
);
grant select on public.academy_arbiter_records to authenticated;
grant all on public.academy_arbiter_records to service_role;
alter table public.academy_arbiter_records enable row level security;
create policy arbiter_records_read on public.academy_arbiter_records for select to authenticated
  using (auth_user_id = auth.uid() or public.is_org_member(organization_id, 'admin'));

-- Backfill only real legacy Arbiter memberships. Reject orphaned grants rather than guessing.
insert into public.academy_arbiter_records
  (organization_id,id,auth_user_id,status,must_change_password,created_at,updated_at)
select organization_id,user_id,user_id,status,must_change_password,created_at,updated_at
from public.organization_members where role = 'orbiter';
do $$ begin
  if exists (select 1 from public.orbiter_tournament_access a
    where not exists (select 1 from public.academy_arbiter_records r
      where r.organization_id=a.organization_id and r.id=a.user_id)) then
    raise exception 'Orphaned Arbiter access requires manual review; migration rolled back';
  end if;
end $$;

insert into public.academy_orbiter_contacts(organization_id,user_id,email,display_name)
select r.organization_id,r.id,lower(btrim(u.email)),null from public.academy_arbiter_records r
join auth.users u on u.id=r.auth_user_id where u.email is not null
on conflict(organization_id,user_id) do nothing;

-- Keep the legacy API column name, but its value is now the stable record ID.
alter table public.orbiter_tournament_access drop constraint if exists orbiter_tournament_access_user_id_fkey;
alter table public.orbiter_tournament_access add constraint orbiter_access_record_fkey
  foreign key (organization_id,user_id) references public.academy_arbiter_records(organization_id,id) on delete restrict;
alter table public.academy_orbiter_contacts drop constraint if exists academy_orbiter_contacts_user_id_fkey;
alter table public.academy_orbiter_contacts add constraint arbiter_contacts_record_fkey
  foreign key (organization_id,user_id) references public.academy_arbiter_records(organization_id,id) on delete restrict;
alter table public.academy_orbiter_email_attempts drop constraint if exists academy_orbiter_email_attempts_user_id_fkey;
alter table public.academy_orbiter_email_attempts add constraint arbiter_attempts_record_fkey
  foreign key (organization_id,user_id) references public.academy_arbiter_records(organization_id,id) on delete restrict;

create function public.academy_my_arbiter_records() returns setof public.academy_arbiter_records
language sql stable security definer set search_path = public as $$
  select r.* from public.academy_arbiter_records r where r.auth_user_id=auth.uid();
$$;
revoke all on function public.academy_my_arbiter_records() from public,anon;
grant execute on function public.academy_my_arbiter_records() to authenticated;

create function public.arbiter_record_is_current_user(_org_id uuid,_record_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.academy_arbiter_records r where r.organization_id=_org_id
    and r.id=_record_id and r.auth_user_id=auth.uid() and r.status='active' and r.retired_at is null);
$$;
revoke all on function public.arbiter_record_is_current_user(uuid,uuid) from public,anon;
grant execute on function public.arbiter_record_is_current_user(uuid,uuid) to authenticated;

drop policy if exists orbiter_access_select on public.orbiter_tournament_access;
create policy orbiter_access_select on public.orbiter_tournament_access for select to authenticated
  using(public.arbiter_record_is_current_user(organization_id,user_id)
    or public.is_org_member(organization_id,'admin') or public.has_role(auth.uid(),'admin'));
drop policy if exists orbiter_permissions_select on public.orbiter_permissions;
create policy orbiter_permissions_select on public.orbiter_permissions for select to authenticated
  using(exists(select 1 from public.orbiter_tournament_access a where a.id=access_id
    and (public.arbiter_record_is_current_user(a.organization_id,a.user_id)
      or public.is_org_member(a.organization_id,'admin') or public.has_role(auth.uid(),'admin'))));

create or replace function public.orbiter_has_event_access(_event_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.orbiter_tournament_access a where a.event_id=_event_id
    and public.arbiter_record_is_current_user(a.organization_id,a.user_id)
    and public.orbiter_access_is_live(a.status,a.expires_at));
$$;
create or replace function public.orbiter_has_tournament_access(_tournament_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.tournaments t join public.orbiter_tournament_access a
    on a.organization_id=t.organization_id and (a.tournament_id=t.id or a.event_id=t.event_id)
    where t.id=_tournament_id and public.arbiter_record_is_current_user(a.organization_id,a.user_id)
    and public.orbiter_access_is_live(a.status,a.expires_at));
$$;
create or replace function public.orbiter_has_permission(_tournament_id uuid,_permission public.orbiter_permission)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.tournaments t join public.orbiter_tournament_access a
    on a.organization_id=t.organization_id and (a.tournament_id=t.id or a.event_id=t.event_id)
    join public.orbiter_permissions p on p.access_id=a.id where t.id=_tournament_id
    and p.permission=_permission and public.arbiter_record_is_current_user(a.organization_id,a.user_id)
    and public.orbiter_access_is_live(a.status,a.expires_at));
$$;
create or replace function public.orbiter_has_event_permission(_event_id uuid,_permission public.orbiter_permission)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.orbiter_tournament_access a join public.orbiter_permissions p on p.access_id=a.id
    where a.event_id=_event_id and p.permission=_permission
    and public.arbiter_record_is_current_user(a.organization_id,a.user_id)
    and public.orbiter_access_is_live(a.status,a.expires_at));
$$;
create or replace function public.orbiter_has_write_permission(_tournament_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.orbiter_has_permission(_tournament_id,'checkin')
    or public.orbiter_has_permission(_tournament_id,'rounds')
    or public.orbiter_has_permission(_tournament_id,'playoff')
    or public.orbiter_has_permission(_tournament_id,'results');
$$;

-- Management guard is record-based; staff ownership is never changed.
create or replace function public.academy_role_of(_org_id uuid,_user_id uuid) returns public.org_role
language sql stable security definer set search_path = public as $$
  select case when exists(select 1 from public.academy_arbiter_records where organization_id=_org_id
    and id=_user_id and status='active' and retired_at is null) then 'orbiter'::public.org_role else
    (select role from public.organization_members where organization_id=_org_id and user_id=_user_id and status='active') end
  where _user_id=auth.uid() or public.arbiter_record_is_current_user(_org_id,_user_id)
    or public.is_org_member(_org_id,'admin') or public.has_role(auth.uid(),'admin');
$$;

create function public.academy_edit_arbiter_record(_org_id uuid,_record_id uuid,_email text,_display_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _r public.academy_arbiter_records; _target uuid; _matches int; _normalized text:=lower(btrim(_email));
  _changed boolean; _old_email text;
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
  if exists(select 1 from public.academy_orbiter_contacts where organization_id=_org_id and user_id<>_record_id and email=_normalized)
    or (_target is not null and exists(select 1 from public.academy_arbiter_records where organization_id=_org_id
      and id<>_record_id and auth_user_id=_target)) then
    raise exception 'This account is already associated with another Arbiter record' using errcode='23505',hint='contact_conflict'; end if;
  select coalesce(c.email,u.email) into _old_email from public.academy_arbiter_records r
    left join public.academy_orbiter_contacts c on c.organization_id=r.organization_id and c.user_id=r.id
    left join auth.users u on u.id=r.auth_user_id where r.organization_id=_org_id and r.id=_record_id;
  _changed:=_old_email is distinct from _normalized;
  if _target is not null and _target is distinct from _r.auth_user_id then
    update public.academy_arbiter_records set auth_user_id=_target,must_change_password=false,updated_at=now()
      where organization_id=_org_id and id=_record_id;
    perform public.academy_record_audit_event(_org_id,'orbiter_details_updated',_record_id,null,'arbiter_record',_record_id,
      jsonb_build_object('association_changed',true,'previous_auth_user_id',_r.auth_user_id,'auth_user_id',_target,'record_id',_record_id));
  end if;
  insert into public.academy_orbiter_contacts(organization_id,user_id,email,display_name)
    values(_org_id,_record_id,_normalized,nullif(btrim(_display_name),''))
    on conflict(organization_id,user_id) do update set email=excluded.email,display_name=excluded.display_name,
      revision=academy_orbiter_contacts.revision+case when academy_orbiter_contacts.email is distinct from excluded.email
        or academy_orbiter_contacts.display_name is distinct from excluded.display_name then 1 else 0 end,updated_at=now();
  perform public.academy_record_audit_event(_org_id,'orbiter_details_updated',_record_id,null,'arbiter_record',_record_id,
    jsonb_build_object('record_id',_record_id,'email',_normalized,'account_unchanged',_target is null or _target=_r.auth_user_id));
  return jsonb_build_object('email',_normalized,'displayName',nullif(btrim(_display_name),''),'emailChanged',_changed,
    'associated',_target is not null and _target is distinct from _r.auth_user_id,'recordId',_record_id,'conflict',null);
end $$;
revoke all on function public.academy_edit_arbiter_record(uuid,uuid,text,text) from public,anon;
grant execute on function public.academy_edit_arbiter_record(uuid,uuid,text,text) to authenticated;

-- Disable legacy copy semantics even for direct callers.
create or replace function public.academy_link_orbiter_existing_account(_org_id uuid,_source_user_id uuid,_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _result jsonb; _name text;
begin
  perform public.assert_academy_admin(_org_id);
  select display_name into _name from public.academy_orbiter_contacts where organization_id=_org_id and user_id=_source_user_id;
  _result:=public.academy_edit_arbiter_record(_org_id,_source_user_id,_email,_name);
  return jsonb_build_object('state','linked','userId',_source_user_id,'added',0,'skipped',0);
end $$;

create or replace function public.academy_set_orbiter_membership(_org_id uuid,_user_id uuid,_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _r public.academy_arbiter_records; _revoked int:=0;
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text,0));
  select * into _r from public.academy_arbiter_records where organization_id=_org_id and id=_user_id for update;
  if _r.id is null or _r.retired_at is not null then raise exception 'Arbiter record unavailable' using errcode='42501'; end if;
  if _action not in ('remove','restore') then raise exception 'Unknown action' using errcode='22023'; end if;
  if _action='remove' then
    update public.orbiter_tournament_access set status='revoked',revoked_at=now()
      where organization_id=_org_id and user_id=_user_id and status<>'revoked';
    get diagnostics _revoked=row_count;
  end if;
  update public.academy_arbiter_records set status=case when _action='remove' then 'suspended'::public.member_status
    else 'active'::public.member_status end,updated_at=now() where organization_id=_org_id and id=_user_id;
  -- Legacy onboarding projection only; never mutate staff/ordinary memberships.
  update public.organization_members set status=case when _action='remove' then 'suspended'::public.member_status
    else 'active'::public.member_status end where organization_id=_org_id and user_id=_r.auth_user_id and role='orbiter';
  perform public.academy_record_audit_event(_org_id,case when _action='remove' then 'orbiter_removed' else 'orbiter_restored' end,
    _user_id,null,'arbiter_record',_user_id,jsonb_build_object('record_id',_user_id,'auth_user_id',_r.auth_user_id,'revoked_assignments',_revoked));
  return jsonb_build_object('status',case when _action='remove' then 'suspended' else 'active' end,'revoked_assignments',_revoked);
end $$;

create function public.academy_retire_arbiter_record(_org_id uuid,_record_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare _r public.academy_arbiter_records; _email text;
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text,0));
  select * into _r from public.academy_arbiter_records where organization_id=_org_id and id=_record_id for update;
  if _r.id is null then raise exception 'Arbiter record unavailable' using errcode='42501'; end if;
  select email into _email from public.academy_orbiter_contacts where organization_id=_org_id and user_id=_record_id;
  if _r.retired_at is null then
    perform public.academy_set_orbiter_membership(_org_id,_record_id,'remove');
    update public.academy_arbiter_records set retired_at=now(),auth_user_id=null,must_change_password=false,updated_at=now()
      where organization_id=_org_id and id=_record_id;
    perform public.academy_record_audit_event(_org_id,'orbiter_deleted',_record_id,null,'arbiter_record',_record_id,
      jsonb_build_object('record_id',_record_id,'previous_auth_user_id',_r.auth_user_id,'academy_only',true,'history_retained',true));
  end if;
  return jsonb_build_object('userId',_record_id,'email',_email);
end $$;
revoke all on function public.academy_retire_arbiter_record(uuid,uuid) from public,anon;
grant execute on function public.academy_retire_arbiter_record(uuid,uuid) to authenticated;

-- Retired records and access history must not be purged through old cleanup RPCs.
create or replace function public.academy_finalize_orbiter_deletion(_org_id uuid,_user_id uuid,_email text)
returns jsonb language sql security definer set search_path = public as $$
  select public.academy_retire_arbiter_record(_org_id,_user_id);
$$;

create or replace function public.academy_prepare_orbiter_deletion(_org_id uuid,_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
begin
  perform public.assert_academy_admin(_org_id);
  raise exception 'Global account deletion is not an academy Arbiter operation' using errcode='42501';
end $$;
create or replace function public.academy_update_orbiter_details(_org_id uuid,_user_id uuid,_email text,_display_name text)
returns jsonb language sql security definer set search_path=public as $$
  select public.academy_edit_arbiter_record(_org_id,_user_id,_email,_display_name);
$$;
revoke delete on public.orbiter_tournament_access,public.orbiter_permissions from authenticated;

-- Provisioning reuses one record per academy/account; staff roles coexist unchanged.
create or replace function public.academy_provision_orbiter(
  _org_id uuid,_user_id uuid,_email text,_display_name text default null,
  _assignments jsonb default '[]'::jsonb,_must_change_password boolean default true
) returns jsonb language plpgsql security definer set search_path=public as $$
declare _id uuid; _row jsonb; _tids uuid[]; _eids uuid[];
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text,0));
  if (select count(*) from auth.users where lower(btrim(email))=lower(btrim(_email)))<>1 then
    raise exception 'Account identity is ambiguous' using errcode='23505'; end if;
  if exists(select 1 from public.academy_orbiter_invites where organization_id=_org_id and status='pending'
    and lower(btrim(email))=lower(btrim(_email))) then raise exception 'Pending invitation requires review' using errcode='23505'; end if;
  if not exists(select 1 from auth.users where id=_user_id and lower(btrim(email))=lower(btrim(_email))) then
    raise exception 'Account email could not be verified' using errcode='22023'; end if;
  if exists(select 1 from public.academy_orbiter_contacts c join public.academy_arbiter_records r
    on r.organization_id=c.organization_id and r.id=c.user_id where c.organization_id=_org_id
    and c.email=lower(btrim(_email)) and r.auth_user_id is distinct from _user_id) then
    raise exception 'Email belongs to another Arbiter record' using errcode='23505'; end if;
  select coalesce(array_agg((a->>'tournament_id')::uuid) filter(where a->>'tournament_id' is not null),'{}'),
    coalesce(array_agg((a->>'event_id')::uuid) filter(where a->>'event_id' is not null),'{}')
    into _tids,_eids from jsonb_array_elements(_assignments) a;
  perform public.assert_tournaments_in_academy(_org_id,_tids);
  perform public.assert_events_in_academy(_org_id,_eids);
  select id into _id from public.academy_arbiter_records where organization_id=_org_id and auth_user_id=_user_id;
  if _id is null then
    _id:=gen_random_uuid();
    insert into public.academy_arbiter_records(organization_id,id,auth_user_id,must_change_password)
      values(_org_id,_id,_user_id,coalesce(_must_change_password,false));
    perform public.academy_record_audit_event(_org_id,'orbiter_added',_id,null,'arbiter_record',_id,
      jsonb_build_object('record_id',_id,'auth_user_id',_user_id));
  elsif exists(select 1 from public.academy_arbiter_records where organization_id=_org_id and id=_id
    and (retired_at is not null or status<>'active')) then
    raise exception 'Restore the existing Arbiter before adding assignments' using errcode='42501';
  end if;
  insert into public.academy_orbiter_contacts(organization_id,user_id,email,display_name)
    values(_org_id,_id,lower(btrim(_email)),nullif(btrim(_display_name),''))
    on conflict(organization_id,user_id) do nothing;
  for _row in select a from jsonb_array_elements(_assignments) a loop
    if not exists(select 1 from public.orbiter_tournament_access where organization_id=_org_id and user_id=_id
      and (tournament_id=nullif(_row->>'tournament_id','')::uuid or event_id=nullif(_row->>'event_id','')::uuid)) then
      perform public.apply_orbiter_target_assignment(_org_id,_id,nullif(_row->>'tournament_id','')::uuid,
        nullif(_row->>'event_id','')::uuid,nullif(_row->>'expires_at','')::timestamptz,
        (select coalesce(array_agg(p::public.orbiter_permission),'{}')
          from jsonb_array_elements_text(coalesce(_row->'permissions','[]')) p));
    end if;
  end loop;

  return jsonb_build_object('state','active','user_id',_id,'auth_user_id',_user_id,'must_change_password',_must_change_password);
end $$;

-- Preserve legacy pending invitation behavior, but route existing users through the new writer.
alter function public.academy_invite_orbiter(uuid,text,text,jsonb) rename to academy_invite_orbiter_legacy_identity;
revoke all on function public.academy_invite_orbiter_legacy_identity(uuid,text,text,jsonb) from public,anon,authenticated;
create function public.academy_invite_orbiter(_org_id uuid,_email text,_display_name text default null,_assignments jsonb default '[]')
returns jsonb language plpgsql security definer set search_path=public as $$
declare _n int; _uid uuid;
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text,0));
  select count(*),min(id::text)::uuid into _n,_uid from auth.users where lower(btrim(email))=lower(btrim(_email));
  if _n>1 then raise exception 'Ambiguous account' using errcode='23505'; end if;
  if _n=1 then return public.academy_provision_orbiter(_org_id,_uid,_email,_display_name,_assignments,false); end if;
  return public.academy_invite_orbiter_legacy_identity(_org_id,_email,_display_name,_assignments);
end $$;
revoke all on function public.academy_invite_orbiter(uuid,text,text,jsonb) from public,anon;
grant execute on function public.academy_invite_orbiter(uuid,text,text,jsonb) to authenticated;

-- Claim only the authenticated account's verified email; never change existing staff roles.
create or replace function public.claim_academy_orbiter_invites() returns integer
language plpgsql security definer set search_path=public as $$
declare _u auth.users; _i record; _a record; _rid uuid; _aid uuid; _n int:=0;
begin
  select * into _u from auth.users where id=auth.uid();
  if _u.id is null or _u.email_confirmed_at is null then return 0; end if;
  for _i in select * from public.academy_orbiter_invites where status='pending'
    and lower(btrim(email))=lower(btrim(_u.email)) order by organization_id for update loop
    perform pg_advisory_xact_lock(hashtextextended(_i.organization_id::text,0));
    if exists(select 1 from public.academy_arbiter_records where organization_id=_i.organization_id and auth_user_id=_u.id)
      or exists(select 1 from public.academy_orbiter_contacts where organization_id=_i.organization_id and email=lower(btrim(_u.email))) then
      raise exception 'Invitation conflicts with existing Arbiter; organizer review required' using errcode='23505'; end if;
    _rid:=gen_random_uuid();
    insert into public.academy_arbiter_records(organization_id,id,auth_user_id) values(_i.organization_id,_rid,_u.id);
    insert into public.academy_orbiter_contacts(organization_id,user_id,email,display_name)
      values(_i.organization_id,_rid,lower(btrim(_u.email)),_i.display_name);
    for _a in select * from public.academy_orbiter_invite_assignments where invite_id=_i.id and status='active' loop
      -- Trusted self-claim inserts only the saved specification; avoids admin-only grant audit writer.
      insert into public.orbiter_tournament_access(organization_id,user_id,tournament_id,event_id,status,expires_at,granted_by)
        values(_i.organization_id,_rid,_a.tournament_id,_a.event_id,'active',_a.expires_at,_i.invited_by) returning id into _aid;
      insert into public.orbiter_permissions(access_id,permission) select _aid,p from unnest(_a.permissions) p;
    end loop;
    update public.academy_orbiter_invites set status='accepted',accepted_user_id=_u.id,accepted_at=now() where id=_i.id;
    perform public.academy_record_audit_event(_i.organization_id,'orbiter_invite_claimed',_rid,null,'arbiter_record',_rid,
      jsonb_build_object('record_id',_rid,'auth_user_id',_u.id,'invite_id',_i.id));
    _n:=_n+1;
  end loop;
  return _n;
end $$;

create or replace function public.academy_begin_orbiter_email(_org_id uuid,_user_id uuid,_fingerprint text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare _r public.academy_arbiter_records; _email text; _name text; _revision int; _last public.academy_orbiter_email_attempts; _id uuid;
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text,0));
  select * into _r from public.academy_arbiter_records where organization_id=_org_id and id=_user_id;
  if _r.id is null or _r.status<>'active' or _r.retired_at is not null or _r.auth_user_id is null then
    raise exception 'Arbiter is not active or associated' using errcode='42501'; end if;
  select coalesce(c.email,u.email),c.display_name,coalesce(c.revision,0) into _email,_name,_revision
    from auth.users u left join public.academy_orbiter_contacts c on c.organization_id=_org_id and c.user_id=_user_id
    where u.id=_r.auth_user_id;
  if _email is null then raise exception 'Arbiter email unavailable'; end if;
  select * into _last from public.academy_orbiter_email_attempts where organization_id=_org_id and user_id=_user_id
    order by started_at desc limit 1;
  if _last.started_at>now()-interval '60 seconds' then
    return jsonb_build_object('allowed',false,'error','Please wait a minute before sending another email.'); end if;
  if _last.id is not null and _last.status<>'accepted' and _last.recipient=_email and _last.revision=_revision
    and _last.fingerprint=_fingerprint and _last.started_at>now()-interval '23 hours' then
    _id:=_last.id;
    update public.academy_orbiter_email_attempts set status='sending',started_at=now(),finished_at=null,error=null where id=_id;
  else
    insert into public.academy_orbiter_email_attempts(organization_id,user_id,recipient,revision,fingerprint)
      values(_org_id,_user_id,_email,_revision,_fingerprint) returning id into _id;
  end if;
  return jsonb_build_object('allowed',true,'attemptId',_id,'email',_email,'displayName',_name);
end $$;

-- Setup is always tied to a real account, never the stable record UUID.
create or replace function public.academy_complete_password_change(_org_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare _count int;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  update public.academy_arbiter_records set must_change_password=false where organization_id=_org_id
    and auth_user_id=auth.uid() and must_change_password;
  get diagnostics _count=row_count;
  update public.organization_members set must_change_password=false where organization_id=_org_id
    and user_id=auth.uid() and must_change_password;
  if _count>0 then perform public.academy_record_audit_event(_org_id,'orbiter_password_changed',auth.uid(),null,
    'organization_member',null,jsonb_build_object('self_service',true)); end if;
  return jsonb_build_object('cleared',_count>0);
end $$;
create or replace function public.academy_orbiter_reset_target(_org_id uuid,_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
  perform public.assert_academy_admin(_org_id);
  raise exception 'Use Forgot password for the associated account; academy admins cannot reset shared account passwords' using errcode='42501';
end $$;
create or replace function public.orbiter_host_organization_names() returns table(id uuid,name text)
language sql stable security definer set search_path=public as $$
  select o.id,o.name from public.organizations o where exists(select 1 from public.orbiter_tournament_access a
    where a.organization_id=o.id and public.arbiter_record_is_current_user(a.organization_id,a.user_id)
      and public.orbiter_access_is_live(a.status,a.expires_at));
$$;

create or replace function public.academy_record_audit_event(
  _org_id uuid,
  _action text,
  _target_user_id uuid default null,
  _target_tournament_id uuid default null,
  _target_type text default null,
  _target_id uuid default null,
  _metadata jsonb default '{}'::jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _role public.org_role;
  _action_clean text := trim(coalesce(_action, ''));
  _category text;
  _meta jsonb := coalesce(_metadata, '{}'::jsonb);
  _id uuid;
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if _org_id is null or _action_clean = '' then
    raise exception 'organization and action are required' using errcode = '22023';
  end if;

  -- Fixed vocabulary: clients cannot invent event types.
  _category := public.academy_audit_action_category(_action_clean);
  if _category is null then
    raise exception 'unknown audit action %', _action_clean using errcode = '22023';
  end if;

  -- Metadata must be a JSON object so the admin view never has to defend
  -- against scalars/arrays, and stays bounded in size.
  if jsonb_typeof(_meta) <> 'object' then
    raise exception 'audit metadata must be a json object' using errcode = '22023';
  end if;
  if length(_meta::text) > 8000 then
    raise exception 'audit metadata too large' using errcode = '22023';
  end if;

  select m.role into _role
    from public.organization_members m
   where m.organization_id = _org_id
     and m.user_id = _uid
     and m.status = 'active'
   limit 1;

  if _role is null and exists(select 1 from public.academy_arbiter_records where organization_id=_org_id
    and auth_user_id=_uid and status='active' and retired_at is null) then _role:='orbiter'; end if;
  if _role is null and not public.has_role(_uid, 'admin') then
    raise exception 'forbidden: not a member of this academy' using errcode = '42501';
  end if;

  if _target_tournament_id is not null and not exists (
    select 1 from public.tournaments t
     where t.id = _target_tournament_id and t.organization_id = _org_id
  ) then
    raise exception 'forbidden: tournament belongs to another academy' using errcode = '42501';
  end if;

  -- Orbiters are operators, not administrators of the trail: they may only
  -- record operational events, and only for a tournament whose access is live.
  if _role = 'orbiter' then
    if _action_clean in ('orbiter_invite_claimed','orbiter_password_changed') then
      -- Self-service claim path (claim_academy_orbiter_invites): the actor and
      -- the target are the same person.
      if _target_user_id is distinct from _uid and not public.arbiter_record_is_current_user(_org_id,_target_user_id) then
        raise exception 'forbidden: orbiters may only record their own claim'
          using errcode = '42501';
      end if;
    elsif _category <> 'operation' then
      raise exception 'forbidden: orbiters may not record access events'
        using errcode = '42501';
    elsif _target_tournament_id is null
       or not public.orbiter_has_tournament_access(_target_tournament_id) then
      raise exception 'forbidden: no live access to this tournament'
        using errcode = '42501';
    end if;
  end if;

  insert into public.academy_audit_log
    (organization_id, actor_user_id, actor_role, action, target_user_id,
     target_tournament_id, target_type, target_id, metadata)
  values
    (_org_id, _uid, _role, _action_clean, _target_user_id,
     _target_tournament_id, _target_type, _target_id, _meta)
  returning id into _id;

  return _id;
end;
$$;

-- Record-only accounts remain operators, not staff. Staff predicates are unchanged.
create or replace function public.is_org_member(_org_id uuid,_min_role public.org_role default 'member') returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.organization_members m where m.organization_id=_org_id and m.user_id=auth.uid()
    and m.status='active' and case _min_role
      when 'member' then m.role in ('member','admin','owner') when 'admin' then m.role in ('admin','owner')
      when 'owner' then m.role='owner' when 'orbiter' then false end)
    or (_min_role='orbiter' and exists(select 1 from public.academy_arbiter_records r where r.organization_id=_org_id
      and r.auth_user_id=auth.uid() and r.status='active' and r.retired_at is null));
$$;
create or replace function public.academy_role(_org_id uuid) returns public.org_role
language sql stable security definer set search_path=public as $$
  select coalesce((select role from public.organization_members where organization_id=_org_id
    and user_id=auth.uid() and status='active'),case when public.is_org_member(_org_id,'orbiter') then 'orbiter'::public.org_role end);
$$;

-- Bootstrap must not create a new owner academy for an existing record-only Arbiter.
alter function public.bootstrap_default_org(text) rename to bootstrap_default_org_legacy_identity;
revoke all on function public.bootstrap_default_org_legacy_identity(text) from public,anon,authenticated;
create function public.bootstrap_default_org(_name text default null)
returns table(organization_id uuid,name text,kind public.org_kind,role public.org_role)
language plpgsql security definer set search_path=public as $$
declare _r public.academy_arbiter_records; _first timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  select * into _r from public.academy_arbiter_records where auth_user_id=auth.uid() and retired_at is null order by created_at limit 1;
  select min(created_at) into _first from public.organization_members where user_id=auth.uid();
  if _r.id is not null and (_first is null or _r.created_at<_first) then
    return query select o.id,o.name,o.kind,'orbiter'::public.org_role from public.organizations o where o.id=_r.organization_id;
    return;
  end if;
  return query select * from public.bootstrap_default_org_legacy_identity(_name);
end $$;
revoke all on function public.bootstrap_default_org(text) from public,anon;
grant execute on function public.bootstrap_default_org(text) to authenticated;

-- Remove old role-only memberships now that records are authoritative; keep staff intact.
-- The accounts survive and the legacy role can no longer bootstrap access for a former account.
delete from public.organization_members where role='orbiter';
revoke all on function public.orbiter_has_event_access(uuid) from public,anon;
grant execute on function public.orbiter_has_event_access(uuid) to authenticated;
commit;
