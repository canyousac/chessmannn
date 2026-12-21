-- Migration: 0008 - updated_at maintenance triggers
-- Purpose: Keep updated_at columns fresh on UPDATE.

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_organizations_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

create trigger trg_players_updated_at
  before update on public.players
  for each row execute function public.set_updated_at();

create trigger trg_tournaments_updated_at
  before update on public.tournaments
  for each row execute function public.set_updated_at();

-- Down:
-- drop trigger trg_tournaments_updated_at on public.tournaments;
-- drop trigger trg_players_updated_at on public.players;
-- drop trigger trg_organizations_updated_at on public.organizations;
-- drop function public.set_updated_at();
