-- Persist scheduled start separately from the existing completion deadline.
begin;
alter table public.rounds add column if not exists auto_start_at timestamptz;

create index if not exists rounds_auto_start_at_idx
  on public.rounds(auto_start_at) where auto_start_at is not null;

-- Every path, including manual start and undo publish, clears a stale timer.
create or replace function public.rounds_clear_stale_auto_start()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status <> 'paired' or new.published_at is null
     or new.published_at is distinct from old.published_at then
    new.auto_start_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.rounds_clear_stale_auto_start() from public, anon, authenticated;

drop trigger if exists rounds_clear_stale_auto_start on public.rounds;
create trigger rounds_clear_stale_auto_start
  before update on public.rounds
  for each row execute function public.rounds_clear_stale_auto_start();
commit;