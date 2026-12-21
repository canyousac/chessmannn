begin;
drop trigger if exists rounds_clear_stale_auto_start on public.rounds;
drop function if exists public.rounds_clear_stale_auto_start();
drop index if exists public.rounds_auto_start_at_idx;
alter table public.rounds drop column if exists auto_start_at;
commit;