-- Migration: clubs become reusable player groups (replaces player lists)
--
-- Player Lists and Clubs solved the same organizer problem ("reuse the same
-- group of players across tournaments") with two parallel systems. This
-- migration consolidates them onto `clubs`:
--   * clubs gains description / logo_url / created_by / updated_at
--   * club_members (club_id, player_id) makes membership many-to-many
--   * every existing players.club_id affiliation is seeded as membership, and
--     triggers keep affiliation and membership in sync in both directions
--   * player_lists / player_list_members data is migrated into clubs and the
--     tables are left in place (read-only legacy data), nothing is dropped
--
-- Nothing about tournaments, enrollment, pairing, standings, check-in or
-- payments changes: club membership is only a convenient way to select
-- existing player records.

-- 1. Club detail columns -------------------------------------------------
alter table public.clubs add column if not exists description text;
alter table public.clubs add column if not exists logo_url text;
alter table public.clubs add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.clubs add column if not exists updated_at timestamptz not null default now();

-- Merge duplicate club names inside an organization before enforcing the
-- unique index (players keep their affiliation, pointed at the surviving row).
with ranked as (
  select id, organization_id, lower(name) as key,
         first_value(id) over (partition by organization_id, lower(name) order by created_at, id) as keep_id
  from public.clubs
)
update public.players p
set club_id = r.keep_id
from ranked r
where p.club_id = r.id and r.id <> r.keep_id;

delete from public.clubs c
using (
  select id, first_value(id) over (partition by organization_id, lower(name) order by created_at, id) as keep_id
  from public.clubs
) d
where c.id = d.id and d.id <> d.keep_id;

create unique index if not exists clubs_org_name_unique
  on public.clubs (organization_id, lower(name));

drop trigger if exists trg_clubs_updated_at on public.clubs;
create trigger trg_clubs_updated_at
  before update on public.clubs
  for each row execute function public.set_updated_at();

-- 2. Membership ----------------------------------------------------------
create table if not exists public.club_members (
  club_id uuid not null references public.clubs(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (club_id, player_id)
);

create index if not exists club_members_player_id_idx on public.club_members(player_id);

grant select, insert, update, delete on public.club_members to authenticated;
grant all on public.club_members to service_role;

alter table public.club_members enable row level security;

drop policy if exists "club_members_select" on public.club_members;
create policy "club_members_select" on public.club_members for select to authenticated
  using (exists (
    select 1 from public.clubs c
    where c.id = club_id
      and (public.is_org_member(c.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));

drop policy if exists "club_members_insert" on public.club_members;
create policy "club_members_insert" on public.club_members for insert to authenticated
  with check (exists (
    select 1 from public.clubs c
    join public.players p on p.id = player_id
    where c.id = club_id
      and p.organization_id = c.organization_id
      and (public.is_org_member(c.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));

drop policy if exists "club_members_delete" on public.club_members;
create policy "club_members_delete" on public.club_members for delete to authenticated
  using (exists (
    select 1 from public.clubs c
    where c.id = club_id
      and (public.is_org_member(c.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));

-- 3. Seed membership from the existing affiliation -----------------------
insert into public.club_members (club_id, player_id)
select p.club_id, p.id
from public.players p
where p.club_id is not null
on conflict do nothing;

-- 4. Keep affiliation and membership in sync -----------------------------
create or replace function public.sync_player_club_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.club_id is not null and (tg_op = 'INSERT' or new.club_id is distinct from old.club_id) then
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

drop trigger if exists trg_players_club_membership on public.players;
create trigger trg_players_club_membership
  after insert or update of club_id on public.players
  for each row execute function public.sync_player_club_membership();

-- Removing a member also clears the matching affiliation, otherwise the seed
-- above would silently re-add the player on the next affiliation write.
create or replace function public.clear_player_club_affiliation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.players
  set club_id = null
  where id = old.player_id and club_id = old.club_id;
  return old;
end;
$$;

drop trigger if exists trg_club_members_clear_affiliation on public.club_members;
create trigger trg_club_members_clear_affiliation
  after delete on public.club_members
  for each row execute function public.clear_player_club_affiliation();

-- 5. Migrate player lists into clubs -------------------------------------
do $$
begin
  if to_regclass('public.player_lists') is not null then
    insert into public.clubs (organization_id, name, description, created_by, created_at)
    select l.organization_id, l.name, l.description, l.created_by, l.created_at
    from public.player_lists l
    on conflict (organization_id, lower(name)) do nothing;

    insert into public.club_members (club_id, player_id)
    select c.id, m.player_id
    from public.player_list_members m
    join public.player_lists l on l.id = m.player_list_id
    join public.clubs c
      on c.organization_id = l.organization_id and lower(c.name) = lower(l.name)
    on conflict do nothing;
  end if;
end $$;

-- Down:
-- drop trigger trg_club_members_clear_affiliation on public.club_members;
-- drop trigger trg_players_club_membership on public.players;
-- drop function public.clear_player_club_affiliation();
-- drop function public.sync_player_club_membership();
-- drop table public.club_members;
-- alter table public.clubs drop column description, drop column logo_url,
--   drop column created_by, drop column updated_at;
