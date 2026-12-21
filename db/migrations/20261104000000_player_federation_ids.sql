-- Additive only. Apply after reviewing docs/player-federation-ids-rollout.md.
alter type public.registration_field_type add value if not exists 'player_federation_ids';
alter table public.players
  add column if not exists fide_id text,
  add column if not exists aicf_id text,
  add column if not exists ksca_id text;

-- No backfill or new unique index: preserve legacy external_id and duplicates.
-- A scoped advisory lock enforces new writes without rejecting legacy records.
create or replace function public.guard_player_federation_ids()
returns trigger language plpgsql set search_path = public as $$
declare k text; v text; old_v text; other_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text, 0));
  foreach k in array array['fide_id','aicf_id','ksca_id'] loop
    v := nullif(btrim(to_jsonb(new)->>k), '');
    old_v := case when tg_op = 'UPDATE' then nullif(btrim(to_jsonb(old)->>k), '') else null end;
    if v is not null and (
      (k = 'fide_id' and v !~ '^[1-9][0-9]{0,9}$') or
      (k <> 'fide_id' and v !~ '^[A-Za-z0-9/-]{3,30}$')
    ) then raise exception 'Invalid %', k using errcode = '22023'; end if;
    if v is distinct from old_v and old_v is not null then
      raise exception 'Identifier conflict: % is already recorded; organizer review required', k using errcode = '23505';
    end if;
    if v is not null and (v is distinct from old_v or tg_op = 'INSERT') then
      select p.id into other_id from public.players p
        where p.organization_id = new.organization_id and p.id <> new.id
          and (btrim(to_jsonb(p)->>k) = v or
            (k = 'fide_id' and p.player_type = 'fide' and btrim(p.external_id) = v)) limit 1;
      if other_id is not null then raise exception 'Identifier conflict: % already belongs to another player; organizer review required', k using errcode = '23505'; end if;
    end if;
    new := jsonb_populate_record(new, jsonb_build_object(k, v));
  end loop;
  return new;
end $$;
revoke all on function public.guard_player_federation_ids() from public, anon, authenticated;
drop trigger if exists player_federation_ids_guard on public.players;
create trigger player_federation_ids_guard before insert or update of fide_id, aicf_id, ksca_id
  on public.players for each row execute function public.guard_player_federation_ids();

-- Replace the existing shared resolution boundary; caller authorization remains
-- in the organizer/payment RPCs. Invoker rights and existing RLS are unchanged.
create or replace function public.registration_resolve_player(_registration_id uuid)
returns uuid language plpgsql volatile set search_path = public as $$
declare
  r public.registrations%rowtype; p public.players%rowtype;
  ids jsonb := '{}'::jsonb; f record; k text; v text; previous text;
  candidates uuid[]; found_id uuid; club_name text; chosen_club uuid;
begin
  select * into r from public.registrations where id = _registration_id for update;
  if not found then raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(r.organization_id::text, 0));
  -- Read only descriptors belonging to this exact form; arbitrary answers can
  -- never assign player columns or account data.
  for f in select field_key, field_type from public.registration_form_fields where form_id = r.form_id loop
    foreach k in array array['fide_id','aicf_id','ksca_id'] loop
      v := case when f.field_type::text = 'player_federation_ids' then r.answers->f.field_key->>k
        when f.field_key = k then r.answers->>k else null end;
      v := nullif(btrim(v), '');
      if v is not null then
        if jsonb_typeof(case when f.field_type::text = 'player_federation_ids' then r.answers->f.field_key->k else r.answers->k end) <> 'string' then
          raise exception 'Invalid %', k using errcode = '22023';
        end if;
        if (k = 'fide_id' and v !~ '^[1-9][0-9]{0,9}$') or (k <> 'fide_id' and v !~ '^[A-Za-z0-9/-]{3,30}$') then
          raise exception 'Invalid %', k using errcode = '22023';
        end if;
        if ids ? k and ids->>k <> v then raise exception 'Identifier conflict: multiple submitted % values', k using errcode = '23505'; end if;
        ids := ids || jsonb_build_object(k, v);
      end if;
    end loop;
  end loop;
  -- Exact federation-ID matches are authoritative: more than one is a conflict.
  select array_agg(q.id) into candidates from public.players q where q.organization_id = r.organization_id and (
    (ids->>'fide_id' is not null and (q.fide_id = ids->>'fide_id' or (q.player_type = 'fide' and btrim(q.external_id) = ids->>'fide_id')))
    or (ids->>'aicf_id' is not null and q.aicf_id = ids->>'aicf_id')
    or (ids->>'ksca_id' is not null and q.ksca_id = ids->>'ksca_id')
  );
  if cardinality(candidates) > 1 then raise exception 'Identifier conflict: multiple existing players match; organizer review required' using errcode = '23505'; end if;
  found_id := coalesce(r.player_id, candidates[1]);
  -- Without a federation-ID match keep the previous resolver's behaviour:
  -- earliest player by external id, email, then name + date of birth (shared
  -- family emails must not block approval).
  if found_id is null then
    select q.id into found_id from public.players q where q.organization_id = r.organization_id and (
      (r.external_id is not null and q.external_id = r.external_id)
      or (r.email is not null and lower(q.email) = lower(r.email))
      or (r.dob is not null and q.dob = r.dob and lower(q.name) = lower(r.full_name))
    ) order by q.created_at limit 1;
  end if;
  if r.player_id is not null and candidates[1] is not null and r.player_id <> candidates[1] then
    raise exception 'Identifier conflict: submitted IDs belong to a different player; organizer review required' using errcode = '23505';
  end if;
  if found_id is not null then
    select * into p from public.players where id = found_id and organization_id = r.organization_id for update;
    if not found then raise exception 'PLAYER_NOT_FOUND' using errcode = 'no_data_found'; end if;
    foreach k in array array['fide_id','aicf_id','ksca_id'] loop
      previous := nullif(btrim(to_jsonb(p)->>k), '');
      if k = 'fide_id' and previous is null and p.player_type = 'fide' then previous := nullif(btrim(p.external_id), ''); end if;
      if previous is not null and ids->>k is not null and previous <> ids->>k then
        raise exception 'Identifier conflict: % differs from the existing player; organizer review required', k using errcode = '23505';
      end if;
    end loop;
    update public.players set fide_id = coalesce(fide_id, ids->>'fide_id'),
      aicf_id = coalesce(aicf_id, ids->>'aicf_id'), ksca_id = coalesce(ksca_id, ids->>'ksca_id')
      where id = found_id and organization_id = r.organization_id;
  else
    club_name := nullif(trim(coalesce(r.answers->>'club', '')), '');
    if club_name is not null then
      select c.id into chosen_club from public.clubs c where c.organization_id = r.organization_id and lower(c.name) = lower(club_name) limit 1;
      if chosen_club is null then insert into public.clubs (organization_id, name) values (r.organization_id, club_name) returning id into chosen_club; end if;
    end if;
    insert into public.players (organization_id, name, rating, dob, phone, email, federation, club_id, external_id, fide_id, aicf_id, ksca_id)
      values (r.organization_id, r.full_name, coalesce(r.rating, 0), r.dob, r.phone, r.email, r.federation, chosen_club, r.external_id, ids->>'fide_id', ids->>'aicf_id', ids->>'ksca_id') returning id into found_id;
  end if;
  update public.registrations set player_id = found_id where id = r.id;
  return found_id;
end $$;