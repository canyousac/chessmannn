-- Migration: 0049 - event registration branding
-- Purpose: organizer-only customization of the public event registration page
-- (banner images per breakpoint, banner text, per-tournament card icons).
-- Stored as one JSONB document on the event; the public page falls back to the
-- built-in design whenever a value is absent.

alter table public.events
  add column if not exists registration_branding jsonb not null default '{}'::jsonb;

comment on column public.events.registration_branding is
  'Organizer branding for /register/event/{slug}: { hero: {desktop,tablet,mobile}, text: {...}, cardIcons: {tournament_id: iconKey} }.';

-- Public bucket: banner images are rendered on the anonymous registration page.
insert into storage.buckets (id, name, public)
values ('event-banners', 'event-banners', true)
on conflict (id) do nothing;

drop policy if exists "event_banners_public_read" on storage.objects;
create policy "event_banners_public_read" on storage.objects for select
  using (bucket_id = 'event-banners');

-- Files live under a folder named after the owning organization id.
drop policy if exists "event_banners_insert_admin" on storage.objects;
create policy "event_banners_insert_admin" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'event-banners'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );

drop policy if exists "event_banners_update_admin" on storage.objects;
create policy "event_banners_update_admin" on storage.objects for update to authenticated
  using (
    bucket_id = 'event-banners'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );

drop policy if exists "event_banners_delete_admin" on storage.objects;
create policy "event_banners_delete_admin" on storage.objects for delete to authenticated
  using (
    bucket_id = 'event-banners'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );