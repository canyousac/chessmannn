-- Fix Club membership authorization.
--
-- The original INSERT policy joined `players p` and used `c.id = club_id`.
-- Because `p` also has a legacy `club_id` column, PostgreSQL resolved that
-- unqualified name to `p.club_id`, not to the new `club_members.club_id` row.
-- Players without a legacy affiliation therefore failed RLS even when both the
-- player and target Club belonged to the caller's organization.

drop policy if exists "club_members_insert" on public.club_members;
create policy "club_members_insert" on public.club_members for insert to authenticated
  with check (exists (
    select 1
    from public.clubs c
    join public.players p
      on p.id = club_members.player_id
     and p.organization_id = c.organization_id
    where c.id = club_members.club_id
      and (
        public.is_org_member(c.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin')
      )
  ));

-- Keep the SECURITY DEFINER legacy-affiliation sync path subject to the same
-- organization invariant as direct club_members inserts.
create or replace function public.sync_player_club_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.club_id is not null and (tg_op = 'INSERT' or new.club_id is distinct from old.club_id) then
    if not exists (
      select 1
      from public.clubs c
      where c.id = new.club_id
        and c.organization_id = new.organization_id
    ) then
      raise exception 'Player and club must belong to the same organization'
        using errcode = '23514';
    end if;

    insert into public.club_members (club_id, player_id)
    values (new.club_id, new.id)
    on conflict do nothing;
  end if;

  if tg_op = 'UPDATE' and old.club_id is not null and new.club_id is distinct from old.club_id then
    delete from public.club_members where club_id = old.club_id and player_id = new.id;
  end if;

  return new;
end;
$$;