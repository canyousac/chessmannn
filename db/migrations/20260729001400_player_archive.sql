-- Migration: 0014 - player archiving (Bug Fix Sprint, pre-Phase 12)
-- Purpose: players referenced by tournament history must never be hard
-- deleted (that would destroy pairings/results). Instead they are archived:
-- hidden from the default roster while all historical rows stay intact.

alter table public.players
  add column if not exists archived_at timestamptz;

create index if not exists players_archived_at_idx
  on public.players(organization_id, archived_at);

-- Down:
-- drop index if exists players_archived_at_idx;
-- alter table public.players drop column if exists archived_at;
