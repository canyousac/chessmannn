-- Migration: public event registration index (Phase 2 — event-aware Registration Center)
--
-- Purpose: ONE anonymous read that lists the published registration forms of a
-- non-draft event so a player can pick which tournament of the event to enter.
-- It returns no PII and no new data model: every value already exists in
-- registration_forms / tournaments / tournament_payment_settings.
--
-- Additive only. No table, policy or grant is modified.

create or replace function public.public_event_registration_index(_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'event', jsonb_build_object(
      'name', e.name,
      'slug', e.slug,
      'description', e.description,
      'venue', e.venue,
      'city', e.city,
      'country', e.country,
      'start_date', e.start_date,
      'end_date', e.end_date,
      'status', e.status
    ),
    'tournaments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', t.name,
        'slug', t.slug,
        'token', f.public_token,
        'status', f.status,
        'capacity', f.capacity,
        'entry_fee', coalesce(ps.entry_fee, 0),
        'currency', coalesce(ps.currency, 'INR')
      ) order by t.created_at)
      from public.registration_forms f
      join public.tournaments t on t.id = f.tournament_id
      left join public.tournament_payment_settings ps on ps.tournament_id = t.id
      where t.event_id = e.id
        and f.status = 'published'
    ), '[]'::jsonb)
  )
  from public.events e
  where e.slug = _slug
    and e.status <> 'draft';
$$;

comment on function public.public_event_registration_index(text) is
  'Anonymous index of an event''s published tournament registration forms. No PII.';

revoke all on function public.public_event_registration_index(text) from public;
grant execute on function public.public_event_registration_index(text)
  to anon, authenticated, service_role;