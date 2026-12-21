-- Event registration forms: organizer-configured tournament selection.
--
-- Additive only. `tournament_selection` holds the configuration a participant
-- selector is rendered from on the public event form:
--   { "mode": "multiple" | "single",
--     "tournamentIds": ["<uuid>", ...],   -- empty = every tournament of the event
--     "minSelections": 1,
--     "maxSelections": null }             -- null = no limit
--
-- Selected tournaments themselves are NOT stored here: a submission keeps
-- creating one ordinary tournament-scoped registration row per selection, so
-- participant details are never duplicated. Standalone tournament forms simply
-- keep the default '{}' and behave exactly as before.

alter table public.registration_forms
  add column if not exists tournament_selection jsonb not null default '{}'::jsonb;

comment on column public.registration_forms.tournament_selection is
  'Event-form tournament selection configuration (mode, tournamentIds, minSelections, maxSelections). Empty object = defaults.';
