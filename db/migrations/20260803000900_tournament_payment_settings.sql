-- Migration: 0026 - tournament payment settings (Phase 3.1 / ADR-0028)
-- Purpose: per-tournament money settings. The tournament *references* a
--          provider; it never embeds provider credentials.
--
-- Additive only. Kept out of public.tournaments and out of
-- public.registration_forms so the pairing/registration schemas stay untouched
-- and a tournament can have payment settings without a published form.
--
-- entry_fee = 0 means free entry: the public flow skips the payment step
-- entirely (resolvePaymentRequirement in src/lib/payment/requirement.ts).

create table public.tournament_payment_settings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tournament_id uuid not null unique references public.tournaments(id) on delete cascade,
  -- Nullable: a free tournament needs no provider.
  provider public.payment_provider,
  entry_fee numeric(10, 2) not null default 0
    check (entry_fee >= 0 and entry_fee <= 1000000),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  custom_instructions text check (custom_instructions is null or char_length(custom_instructions) <= 2000),
  allow_free_registration boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A paid tournament must say how it is paid. Mirrors
  -- validateTournamentPaymentSettings() in src/lib/payment/settings.ts.
  constraint tournament_payment_settings_provider_required
    check (entry_fee = 0 or provider is not null)
);

create index tournament_payment_settings_org_idx
  on public.tournament_payment_settings(organization_id);

grant select, insert, update, delete on public.tournament_payment_settings to authenticated;
grant all on public.tournament_payment_settings to service_role;
-- Intentionally NO grant to anon: the public payment screen reads these
-- settings through the SECURITY DEFINER function in migration 0027.

alter table public.tournament_payment_settings enable row level security;

create policy "tournament_payment_settings_select" on public.tournament_payment_settings
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "tournament_payment_settings_insert" on public.tournament_payment_settings
  for insert to authenticated
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "tournament_payment_settings_update" on public.tournament_payment_settings
  for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "tournament_payment_settings_delete" on public.tournament_payment_settings
  for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

create trigger trg_tournament_payment_settings_updated_at
  before update on public.tournament_payment_settings
  for each row execute function public.set_updated_at();

-- Down:
-- drop table if exists public.tournament_payment_settings;
