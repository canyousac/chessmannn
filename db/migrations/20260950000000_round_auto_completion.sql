-- Migration: round auto-completion deadline
-- Purpose: persist a server-side pending-completion deadline on rounds. No new
-- round status: an in_progress round with auto_complete_at set is "pending
-- completion". The deadline is armed/cleared by triggers so every result write
-- path (organizer entry, bulk entry, online sync) stays consistent.

alter table public.rounds add column if not exists auto_complete_at timestamptz;

create index if not exists rounds_auto_complete_at_idx
  on public.rounds(auto_complete_at)
  where auto_complete_at is not null;

-- Ready = at least one board, and every non-bye board carries a final result
-- (win, draw or forfeit). Missing and 'unplayed' results keep the round open.
create or replace function public.round_ready_for_auto_completion(_round_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.pairings p where p.round_id = _round_id)
     and not exists (
       select 1
       from public.pairings p
       left join public.results res on res.pairing_id = p.id
       where p.round_id = _round_id
         and not p.is_bye
         and (res.id is null or res.result_code in ('unplayed', 'bye'))
     )
$$;

-- Arms a 10-minute window when the round becomes ready (keeping an existing
-- deadline), clears it when it stops being ready. Only in_progress rounds.
create or replace function public.sync_round_auto_completion(_round_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.rounds r
     set auto_complete_at = case
       when public.round_ready_for_auto_completion(r.id)
         then coalesce(r.auto_complete_at, now() + interval '10 minutes')
       else null
     end
   where r.id = _round_id
     and r.status = 'in_progress'
     and r.auto_complete_at is distinct from case
       when public.round_ready_for_auto_completion(r.id)
         then coalesce(r.auto_complete_at, now() + interval '10 minutes')
       else null
     end;
end;
$$;

revoke all on function public.sync_round_auto_completion(uuid) from public, anon, authenticated;
revoke all on function public.round_ready_for_auto_completion(uuid) from public, anon;
grant execute on function public.round_ready_for_auto_completion(uuid) to authenticated, service_role;

create or replace function public.results_sync_round_auto_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _pairing_id uuid := coalesce(new.pairing_id, old.pairing_id);
  _round_id uuid;
begin
  if tg_op = 'DELETE' then _pairing_id := old.pairing_id; end if;
  select p.round_id into _round_id from public.pairings p where p.id = _pairing_id;
  if _round_id is not null then
    perform public.sync_round_auto_completion(_round_id);
  end if;
  return null;
end;
$$;

drop trigger if exists results_sync_round_auto_completion on public.results;
create trigger results_sync_round_auto_completion
  after insert or update or delete on public.results
  for each row execute function public.results_sync_round_auto_completion();

-- A round that leaves in_progress (completed) or is reopened by an unlock never
-- carries an old deadline.
create or replace function public.rounds_clear_stale_auto_completion()
returns trigger
language plpgsql
as $$
begin
  if new.status <> 'in_progress' then
    new.auto_complete_at := null;
  elsif old.status is distinct from new.status then
    new.auto_complete_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists rounds_clear_stale_auto_completion on public.rounds;
create trigger rounds_clear_stale_auto_completion
  before update of status on public.rounds
  for each row execute function public.rounds_clear_stale_auto_completion();

-- Down:
-- drop trigger if exists rounds_clear_stale_auto_completion on public.rounds;
-- drop trigger if exists results_sync_round_auto_completion on public.results;
-- drop function if exists public.rounds_clear_stale_auto_completion();
-- drop function if exists public.results_sync_round_auto_completion();
-- drop function if exists public.sync_round_auto_completion(uuid);
-- drop function if exists public.round_ready_for_auto_completion(uuid);
-- alter table public.rounds drop column if exists auto_complete_at;
