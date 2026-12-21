-- Migration: bug reports from Settings → Help & Support
-- Purpose: organizers can report a bug with optional screenshot. Reports are
-- tied to the reporting user and their active organization. Reporters can read
-- only their own reports; triage happens with the service role.

create table if not exists public.bug_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null,
  reporter_email text,
  what_happened text not null check (char_length(what_happened) between 1 and 4000),
  expected text not null check (char_length(expected) between 1 and 4000),
  feature text not null check (char_length(feature) between 1 and 200),
  page_url text check (page_url is null or char_length(page_url) <= 1000),
  user_agent text check (user_agent is null or char_length(user_agent) <= 500),
  screenshot_path text check (screenshot_path is null or char_length(screenshot_path) <= 500),
  status text not null default 'open' check (status in ('open', 'triaged', 'resolved', 'closed')),
  created_at timestamptz not null default now()
);

grant select, insert on public.bug_reports to authenticated;
grant all on public.bug_reports to service_role;

alter table public.bug_reports enable row level security;

drop policy if exists "Reporters insert their own bug reports" on public.bug_reports;
create policy "Reporters insert their own bug reports"
  on public.bug_reports for insert to authenticated
  with check (user_id = auth.uid() and status = 'open');

drop policy if exists "Reporters read their own bug reports" on public.bug_reports;
create policy "Reporters read their own bug reports"
  on public.bug_reports for select to authenticated
  using (user_id = auth.uid());

-- Private screenshot bucket; files live under "<user_id>/...".
insert into storage.buckets (id, name, public)
values ('bug-report-screenshots', 'bug-report-screenshots', false)
on conflict (id) do nothing;

drop policy if exists "Reporters upload own bug screenshots" on storage.objects;
create policy "Reporters upload own bug screenshots"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'bug-report-screenshots'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Reporters read own bug screenshots" on storage.objects;
create policy "Reporters read own bug screenshots"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'bug-report-screenshots'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
