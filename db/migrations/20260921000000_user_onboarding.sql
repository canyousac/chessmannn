-- Migration: per-user onboarding tour progress
-- Purpose: the mandatory "Getting started" tour resumes at the saved step and
-- is shown again only until the user explicitly selects Finish Tour.
-- Rows hold no personal data: just user id, tour key/version, step and
-- completion time. Users read and write only their own rows.

create table if not exists public.user_onboarding (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tour_key text not null check (tour_key ~ '^[a-z0-9_]{1,64}$'),
  tour_version integer not null default 1 check (tour_version between 1 and 1000),
  current_step integer not null default 0 check (current_step between 0 and 100),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_onboarding_user_tour_unique unique (user_id, tour_key)
);

grant select, insert, update on public.user_onboarding to authenticated;
grant all on public.user_onboarding to service_role;

alter table public.user_onboarding enable row level security;

drop policy if exists "Users read their own onboarding" on public.user_onboarding;
create policy "Users read their own onboarding" on public.user_onboarding
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "Users insert their own onboarding" on public.user_onboarding;
create policy "Users insert their own onboarding" on public.user_onboarding
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Users update their own onboarding" on public.user_onboarding;
create policy "Users update their own onboarding" on public.user_onboarding
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.user_onboarding_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists user_onboarding_touch on public.user_onboarding;
create trigger user_onboarding_touch before update on public.user_onboarding
  for each row execute function public.user_onboarding_touch();
