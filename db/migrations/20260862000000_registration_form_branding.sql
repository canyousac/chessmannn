-- Migration: 0062 - registration form owns public-page branding
-- Purpose: move ownership of the public registration page branding from the
-- event to the registration form. A standalone (tournament) form can now carry
-- its own branding, and two forms on the same event can differ.
--
-- Backward safe:
--   * `events.registration_branding` is NOT dropped. Existing values stay in
--     place and are copied onto the event's registration forms.
--   * Reads fall back to the event document whenever a form has no branding of
--     its own, so nothing disappears if this migration is applied late.

alter table public.registration_forms
  add column if not exists registration_branding jsonb not null default '{}'::jsonb;

comment on column public.registration_forms.registration_branding is
  'Organizer branding for this form''s public registration page: { hero, text, cardIcons, gallery, social, details }. Source of truth; events.registration_branding is legacy fallback only.';

-- Copy existing event branding onto every registration form of that event.
update public.registration_forms f
set registration_branding = e.registration_branding
from public.events e
where f.event_id = e.id
  and coalesce(f.registration_branding, '{}'::jsonb) = '{}'::jsonb
  and coalesce(e.registration_branding, '{}'::jsonb) <> '{}'::jsonb;

-- Grants/RLS: registration_forms already grants select/insert/update/delete to
-- authenticated, select to anon, and all to service_role, with org-scoped
-- policies. A new column inherits them; no policy change is required.
