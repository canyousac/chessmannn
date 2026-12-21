-- Migration: 0017 - organization logo
-- Purpose: Phase 15.0.1 organization identity. Stores the uploaded academy /
-- club logo URL and provisions a public storage bucket for the image itself.
-- Falls back to generated initials in the UI when logo_url is null.

alter table public.organizations
  add column if not exists logo_url text;

-- Public bucket: logos are shown on public tournament pages and reports.
insert into storage.buckets (id, name, public)
values ('organization-logos', 'organization-logos', true)
on conflict (id) do nothing;

-- Anyone can read a logo (public pages / reports).
create policy "organization_logos_public_read" on storage.objects for select
  using (bucket_id = 'organization-logos');

-- Org admins/owners may manage logos under a folder named after the org id.
create policy "organization_logos_insert_admin" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'organization-logos'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );

create policy "organization_logos_update_admin" on storage.objects for update to authenticated
  using (
    bucket_id = 'organization-logos'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );

create policy "organization_logos_delete_admin" on storage.objects for delete to authenticated
  using (
    bucket_id = 'organization-logos'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );
