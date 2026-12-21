-- Migration: 0018 - registration forms (Phase 2.1 / ADR-0027)
-- Purpose: Organizer-defined dynamic registration forms.
--
-- Additive only. No existing table, column, policy, grant or constraint is
-- modified. A tournament without a registration form behaves exactly as before.
--
-- Enum values `file` and `section_header` are reserved now (rendered from a
-- later sub-phase) so that no breaking enum migration is needed later.

create type public.registration_form_status as enum ('draft', 'published', 'closed');

create type public.registration_approval_mode as enum ('manual', 'auto', 'on_payment');

create type public.registration_duplicate_policy as enum ('block', 'warn', 'allow');

create type public.registration_field_type as enum (
  'text',
  'textarea',
  'email',
  'phone',
  'number',
  'date',
  'select',
  'multiselect',
  'radio',
  'checkbox',
  'boolean',
  'rating',
  'federation',
  'club',
  'file',
  'section_header'
);

create table public.registration_forms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  name text not null,
  description text,
  status public.registration_form_status not null default 'draft',
  version int not null default 1 check (version > 0),
  opens_at timestamptz,
  closes_at timestamptz,
  capacity int check (capacity is null or capacity > 0),
  waitlist_enabled boolean not null default true,
  approval_mode public.registration_approval_mode not null default 'manual',
  duplicate_policy public.registration_duplicate_policy not null default 'warn',
  confirmation_message text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint registration_forms_scope_required
    check (tournament_id is not null or event_id is not null),
  constraint registration_forms_window_order
    check (opens_at is null or closes_at is null or closes_at > opens_at)
);

create index registration_forms_organization_id_idx on public.registration_forms(organization_id);
create index registration_forms_tournament_id_idx on public.registration_forms(tournament_id);
create index registration_forms_event_id_idx on public.registration_forms(event_id);
create index registration_forms_status_idx on public.registration_forms(status);

grant select, insert, update, delete on public.registration_forms to authenticated;
grant all on public.registration_forms to service_role;
-- Anonymous registrants read published form definitions only (no PII in a form
-- definition). Submissions themselves are never readable by anon.
grant select on public.registration_forms to anon;

alter table public.registration_forms enable row level security;

create policy "registration_forms_select_member" on public.registration_forms
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "registration_forms_select_public" on public.registration_forms
  for select to anon
  using (status = 'published');
create policy "registration_forms_insert" on public.registration_forms
  for insert to authenticated
  with check (
    (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
    and created_by = auth.uid()
  );
create policy "registration_forms_update" on public.registration_forms
  for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "registration_forms_delete" on public.registration_forms
  for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

create trigger trg_registration_forms_updated_at
  before update on public.registration_forms
  for each row execute function public.set_updated_at();

create table public.registration_form_fields (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.registration_forms(id) on delete cascade,
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,62}$'),
  label text not null check (char_length(label) between 1 and 200),
  help_text text check (help_text is null or char_length(help_text) <= 500),
  field_type public.registration_field_type not null,
  is_required boolean not null default false,
  is_system boolean not null default false,
  position int not null check (position >= 0),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (form_id, field_key)
);

create index registration_form_fields_form_id_position_idx
  on public.registration_form_fields(form_id, position);

grant select, insert, update, delete on public.registration_form_fields to authenticated;
grant all on public.registration_form_fields to service_role;
grant select on public.registration_form_fields to anon;

alter table public.registration_form_fields enable row level security;

create policy "registration_form_fields_select_member" on public.registration_form_fields
  for select to authenticated
  using (exists (
    select 1 from public.registration_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));
create policy "registration_form_fields_select_public" on public.registration_form_fields
  for select to anon
  using (exists (
    select 1 from public.registration_forms f
    where f.id = form_id and f.status = 'published'
  ));
create policy "registration_form_fields_insert" on public.registration_form_fields
  for insert to authenticated
  with check (exists (
    select 1 from public.registration_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));
create policy "registration_form_fields_update" on public.registration_form_fields
  for update to authenticated
  using (exists (
    select 1 from public.registration_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ))
  with check (exists (
    select 1 from public.registration_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));
create policy "registration_form_fields_delete" on public.registration_form_fields
  for delete to authenticated
  using (exists (
    select 1 from public.registration_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));

create trigger trg_registration_form_fields_updated_at
  before update on public.registration_form_fields
  for each row execute function public.set_updated_at();

-- Convenience pointer to the active form. Nullable; existing rows unaffected.
alter table public.tournaments
  add column registration_form_id uuid references public.registration_forms(id) on delete set null;

create index tournaments_registration_form_id_idx on public.tournaments(registration_form_id);

-- Down:
-- drop index if exists public.tournaments_registration_form_id_idx;
-- alter table public.tournaments drop column if exists registration_form_id;
-- drop table if exists public.registration_form_fields;
-- drop table if exists public.registration_forms;
-- drop type if exists public.registration_field_type;
-- drop type if exists public.registration_duplicate_policy;
-- drop type if exists public.registration_approval_mode;
-- drop type if exists public.registration_form_status;
