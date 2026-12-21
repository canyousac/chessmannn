-- Migration: 20261020000100 - event/tournament feedback forms
-- Purpose: Organizer-managed post-event feedback forms (FormsLab-inspired,
-- integrated natively; MIT attribution in src/lib/feedback/).
--
-- Additive only. No existing table, column, policy, grant or constraint is
-- modified. Registration, event, tournament and player data are untouched.
--
-- Design notes:
--   * A form belongs to exactly one event OR one standalone tournament
--     (XOR check constraint).
--   * Publishing writes an immutable version snapshot; submissions reference
--     the exact version the participant saw, so later edits never corrupt
--     historical responses.
--   * Public access goes ONLY through the two SECURITY DEFINER RPCs below
--     (fixed search_path, revoked from public, granted to anon/authenticated).
--     There is intentionally NO anon SELECT policy on any feedback table:
--     unpublished forms and private responses are never exposed.
--   * Eligibility is server-enforced by public.feedback_form_is_open():
--     the form must be published AND its target must be in a terminal
--     lifecycle state (event: completed/archived; tournament:
--     finished/archived). For events, every attached tournament must also be
--     finished/archived, so one unfinished section keeps the event form
--     closed. An event with no tournaments is decided by its own status.
--     Because the check is live, reopening an event/tournament automatically
--     closes the form again.

create type public.feedback_form_status as enum ('draft', 'published', 'closed');

create type public.feedback_field_type as enum (
  'short_text',
  'long_text',
  'single_choice',
  'multiple_choice',
  'dropdown',
  'rating',
  'yes_no',
  'section_heading'
);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.feedback_forms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  description text check (description is null or char_length(description) <= 2000),
  thank_you_message text check (thank_you_message is null or char_length(thank_you_message) <= 1000),
  is_anonymous boolean not null default true,
  status public.feedback_form_status not null default 'draft',
  public_token text not null default public.generate_public_token(),
  version int not null default 0 check (version >= 0),
  published_version_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint feedback_forms_scope_xor
    check ((event_id is not null) <> (tournament_id is not null))
);

create unique index feedback_forms_public_token_uniq on public.feedback_forms(public_token);
create index feedback_forms_organization_id_idx on public.feedback_forms(organization_id);
create index feedback_forms_event_id_idx on public.feedback_forms(event_id);
create index feedback_forms_tournament_id_idx on public.feedback_forms(tournament_id);

grant select, insert, update, delete on public.feedback_forms to authenticated;
grant all on public.feedback_forms to service_role;

alter table public.feedback_forms enable row level security;

create policy "feedback_forms_select_member" on public.feedback_forms
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "feedback_forms_insert" on public.feedback_forms
  for insert to authenticated
  with check (
    (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
    and created_by = auth.uid()
  );
create policy "feedback_forms_update" on public.feedback_forms
  for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "feedback_forms_delete" on public.feedback_forms
  for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

create trigger trg_feedback_forms_updated_at
  before update on public.feedback_forms
  for each row execute function public.set_updated_at();

create table public.feedback_form_fields (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.feedback_forms(id) on delete cascade,
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,62}$'),
  label text not null check (char_length(label) between 1 and 300),
  help_text text check (help_text is null or char_length(help_text) <= 500),
  field_type public.feedback_field_type not null,
  is_required boolean not null default false,
  position int not null check (position >= 0),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (form_id, field_key)
);

create index feedback_form_fields_form_id_position_idx
  on public.feedback_form_fields(form_id, position);

grant select, insert, update, delete on public.feedback_form_fields to authenticated;
grant all on public.feedback_form_fields to service_role;

alter table public.feedback_form_fields enable row level security;

create policy "feedback_form_fields_select_member" on public.feedback_form_fields
  for select to authenticated
  using (exists (
    select 1 from public.feedback_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));
create policy "feedback_form_fields_insert" on public.feedback_form_fields
  for insert to authenticated
  with check (exists (
    select 1 from public.feedback_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));
create policy "feedback_form_fields_update" on public.feedback_form_fields
  for update to authenticated
  using (exists (
    select 1 from public.feedback_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ))
  with check (exists (
    select 1 from public.feedback_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));
create policy "feedback_form_fields_delete" on public.feedback_form_fields
  for delete to authenticated
  using (exists (
    select 1 from public.feedback_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));

create trigger trg_feedback_form_fields_updated_at
  before update on public.feedback_form_fields
  for each row execute function public.set_updated_at();

-- Immutable published snapshots. Rows are never updated or deleted while
-- submissions reference them (submissions use on delete restrict).
create table public.feedback_form_versions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.feedback_forms(id) on delete cascade,
  version int not null check (version > 0),
  title text not null,
  description text,
  thank_you_message text,
  is_anonymous boolean not null,
  fields jsonb not null,
  published_at timestamptz not null default now(),
  unique (form_id, version)
);

create index feedback_form_versions_form_id_idx on public.feedback_form_versions(form_id);

alter table public.feedback_forms
  add constraint feedback_forms_published_version_fk
  foreign key (published_version_id) references public.feedback_form_versions(id) on delete set null;

grant select, insert on public.feedback_form_versions to authenticated;
grant all on public.feedback_form_versions to service_role;

alter table public.feedback_form_versions enable row level security;

create policy "feedback_form_versions_select_member" on public.feedback_form_versions
  for select to authenticated
  using (exists (
    select 1 from public.feedback_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));
create policy "feedback_form_versions_insert_member" on public.feedback_form_versions
  for insert to authenticated
  with check (exists (
    select 1 from public.feedback_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));

create table public.feedback_submissions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.feedback_forms(id) on delete cascade,
  version_id uuid not null references public.feedback_form_versions(id) on delete restrict,
  -- Set only for identified forms, from the verified session (never client input).
  respondent_user_id uuid references auth.users(id) on delete set null,
  -- Best-effort anonymous dedupe token generated by the participant's browser.
  client_token text check (client_token is null or char_length(client_token) between 16 and 64),
  submitted_at timestamptz not null default now()
);

create index feedback_submissions_form_id_idx on public.feedback_submissions(form_id);
-- Idempotency: one submission per identified user per form, and one per
-- anonymous client token per form. A retried submit returns the existing row.
create unique index feedback_submissions_user_uniq
  on public.feedback_submissions(form_id, respondent_user_id)
  where respondent_user_id is not null;
create unique index feedback_submissions_client_uniq
  on public.feedback_submissions(form_id, client_token)
  where client_token is not null;

grant select on public.feedback_submissions to authenticated;
grant all on public.feedback_submissions to service_role;

alter table public.feedback_submissions enable row level security;

create policy "feedback_submissions_select_member" on public.feedback_submissions
  for select to authenticated
  using (exists (
    select 1 from public.feedback_forms f
    where f.id = form_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));
-- No insert/update/delete policies: submissions are written only by the
-- SECURITY DEFINER RPC, and never modified afterwards.

create table public.feedback_submission_answers (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.feedback_submissions(id) on delete cascade,
  field_key text not null,
  value jsonb not null
);

create index feedback_submission_answers_submission_id_idx
  on public.feedback_submission_answers(submission_id);

grant select on public.feedback_submission_answers to authenticated;
grant all on public.feedback_submission_answers to service_role;

alter table public.feedback_submission_answers enable row level security;

create policy "feedback_submission_answers_select_member" on public.feedback_submission_answers
  for select to authenticated
  using (exists (
    select 1 from public.feedback_submissions s
    join public.feedback_forms f on f.id = s.form_id
    where s.id = submission_id
      and (public.is_org_member(f.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  ));

-- ---------------------------------------------------------------------------
-- Central lifecycle eligibility check (server-enforced)
-- ---------------------------------------------------------------------------

create or replace function public.feedback_form_is_open(_form_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce((
    select f.status = 'published'
       and (
         (f.event_id is not null
           and exists (
             select 1 from public.events e
             where e.id = f.event_id and e.status in ('completed', 'archived'))
           -- Every attached tournament must be finished; one unfinished
           -- section keeps the event-level form closed. An event with no
           -- tournaments is decided by its own status alone.
           and not exists (
             select 1 from public.tournaments t
             where t.event_id = f.event_id
               and t.status not in ('finished', 'archived')))
         or
         (f.tournament_id is not null
           and exists (
             select 1 from public.tournaments t
             where t.id = f.tournament_id and t.status in ('finished', 'archived')))
       )
    from public.feedback_forms f
    where f.id = _form_id
  ), false);
$fn$;

comment on function public.feedback_form_is_open(uuid) is
  'True when a feedback form is published AND its event/tournament reached a terminal lifecycle state (event: all sections finished). Live check: reopening the target closes the form again.';

revoke all on function public.feedback_form_is_open(uuid) from public;
grant execute on function public.feedback_form_is_open(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Public RPC: minimal published definition for an eligible form
-- ---------------------------------------------------------------------------

create or replace function public.public_get_feedback_form(_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f public.feedback_forms%rowtype;
  v public.feedback_form_versions%rowtype;
begin
  select * into f from public.feedback_forms where public_token = _token;
  -- Draft, closed, unknown token and not-yet-eligible forms are
  -- indistinguishable to the public: one opaque "unavailable" answer.
  if not found or not public.feedback_form_is_open(f.id) then
    raise exception 'FEEDBACK_UNAVAILABLE' using errcode = 'no_data_found';
  end if;

  select * into v from public.feedback_form_versions where id = f.published_version_id;
  if not found then
    raise exception 'FEEDBACK_UNAVAILABLE' using errcode = 'no_data_found';
  end if;

  return jsonb_build_object(
    'form_id', f.id,
    'version_id', v.id,
    'title', v.title,
    'description', v.description,
    'thank_you_message', v.thank_you_message,
    'is_anonymous', v.is_anonymous,
    'fields', v.fields
  );
end;
$$;

revoke all on function public.public_get_feedback_form(text) from public;
grant execute on function public.public_get_feedback_form(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Public RPC: availability probe for the public event/tournament pages
-- ---------------------------------------------------------------------------

create or replace function public.public_feedback_invitation(_kind text, _slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f public.feedback_forms%rowtype;
begin
  if _kind not in ('event', 'tournament') then
    return jsonb_build_object('available', false);
  end if;

  select * into f
  from public.feedback_forms
  where (
    (_kind = 'event' and event_id = (select id from public.events where slug = _slug))
    or (_kind = 'tournament' and tournament_id = (select id from public.tournaments where slug = _slug))
  )
  order by created_at desc
  limit 1;

  if not found or not public.feedback_form_is_open(f.id) then
    return jsonb_build_object('available', false);
  end if;

  return jsonb_build_object(
    'available', true,
    'token', f.public_token,
    'title', f.title
  );
end;
$$;

revoke all on function public.public_feedback_invitation(text, text) from public;
grant execute on function public.public_feedback_invitation(text, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Public RPC: submit a response (validated, idempotent, rate-limited)
-- ---------------------------------------------------------------------------

create or replace function public.public_submit_feedback(
  _token text,
  _answers jsonb,
  _client_token text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  f public.feedback_forms%rowtype;
  v public.feedback_form_versions%rowtype;
  field jsonb;
  answer jsonb;
  options jsonb;
  scale int;
  recent int;
  submission_id uuid;
  respondent uuid;
begin
  select * into f from public.feedback_forms where public_token = _token;
  if not found or not public.feedback_form_is_open(f.id) then
    raise exception 'FEEDBACK_UNAVAILABLE' using errcode = 'no_data_found';
  end if;

  select * into v from public.feedback_form_versions where id = f.published_version_id;
  if not found then
    raise exception 'FEEDBACK_UNAVAILABLE' using errcode = 'no_data_found';
  end if;

  if jsonb_typeof(_answers) <> 'object' or pg_column_size(_answers) > 65536 then
    raise exception 'FEEDBACK_INVALID' using errcode = 'check_violation';
  end if;

  -- Identity comes only from the verified session; anonymous forms never
  -- store it. auth.uid() is null for anon callers.
  respondent := case when v.is_anonymous then null else auth.uid() end;

  -- Best-effort abuse guard, mirroring the registration rate limit: the same
  -- identity (user or client token) cannot flood one form.
  select count(*) into recent
  from public.feedback_submissions s
  where s.form_id = f.id
    and s.submitted_at > now() - interval '10 minutes'
    and (
      (respondent is not null and s.respondent_user_id = respondent)
      or (_client_token is not null and s.client_token = _client_token)
    );
  if recent >= 3 then
    raise exception 'FEEDBACK_RATE_LIMITED' using errcode = 'too_many_connections';
  end if;

  -- Validate every answer against the exact published version snapshot.
  for field in select value from jsonb_array_elements(v.fields) loop
    answer := _answers -> (field ->> 'key');

    if field ->> 'type' = 'section_heading' then
      continue;
    end if;

    if answer is null or answer = 'null'::jsonb or answer = '""'::jsonb then
      if coalesce((field ->> 'required')::boolean, false) then
        raise exception 'FEEDBACK_REQUIRED:%', field ->> 'key' using errcode = 'check_violation';
      end if;
      continue;
    end if;

    case field ->> 'type'
      when 'short_text' then
        if jsonb_typeof(answer) <> 'string' or char_length(answer #>> '{}') > 2000 then
          raise exception 'FEEDBACK_INVALID:%', field ->> 'key' using errcode = 'check_violation';
        end if;
      when 'long_text' then
        if jsonb_typeof(answer) <> 'string' or char_length(answer #>> '{}') > 5000 then
          raise exception 'FEEDBACK_INVALID:%', field ->> 'key' using errcode = 'check_violation';
        end if;
      when 'single_choice', 'dropdown' then
        options := field -> 'config' -> 'options';
        if jsonb_typeof(answer) <> 'string'
           or not exists (
             select 1 from jsonb_array_elements_text(coalesce(options, '[]'::jsonb)) o
             where o = answer #>> '{}'
           ) then
          raise exception 'FEEDBACK_INVALID:%', field ->> 'key' using errcode = 'check_violation';
        end if;
      when 'multiple_choice' then
        options := field -> 'config' -> 'options';
        if jsonb_typeof(answer) <> 'array'
           or jsonb_array_length(answer) = 0
           or exists (
             select 1 from jsonb_array_elements_text(answer) a
             where not exists (
               select 1 from jsonb_array_elements_text(coalesce(options, '[]'::jsonb)) o
               where o = a
             )
           ) then
          raise exception 'FEEDBACK_INVALID:%', field ->> 'key' using errcode = 'check_violation';
        end if;
      when 'rating' then
        scale := coalesce((field -> 'config' ->> 'scale')::int, 5);
        if jsonb_typeof(answer) <> 'number'
           or (answer::text)::numeric < 1
           or (answer::text)::numeric > scale
           or (answer::text)::numeric <> floor((answer::text)::numeric) then
          raise exception 'FEEDBACK_INVALID:%', field ->> 'key' using errcode = 'check_violation';
        end if;
      when 'yes_no' then
        if jsonb_typeof(answer) <> 'boolean' then
          raise exception 'FEEDBACK_INVALID:%', field ->> 'key' using errcode = 'check_violation';
        end if;
      else
        raise exception 'FEEDBACK_INVALID:%', field ->> 'key' using errcode = 'check_violation';
    end case;
  end loop;

  -- Reject answers to unknown keys so payloads cannot smuggle extra data.
  if exists (
    select 1 from jsonb_object_keys(_answers) k
    where not exists (
      select 1 from jsonb_array_elements(v.fields) field
      where field ->> 'key' = k and field ->> 'type' <> 'section_heading'
    )
  ) then
    raise exception 'FEEDBACK_INVALID' using errcode = 'check_violation';
  end if;

  -- Idempotent insert: a retried or double submission returns the existing
  -- row instead of failing or duplicating.
  insert into public.feedback_submissions (form_id, version_id, respondent_user_id, client_token)
  values (f.id, v.id, respondent, nullif(trim(coalesce(_client_token, '')), ''))
  on conflict do nothing
  returning id into submission_id;

  if submission_id is null then
    select s.id into submission_id
    from public.feedback_submissions s
    where s.form_id = f.id
      and (
        (respondent is not null and s.respondent_user_id = respondent)
        or (respondent is null and _client_token is not null and s.client_token = _client_token)
      )
    order by s.submitted_at asc
    limit 1;
    return jsonb_build_object('submission_id', submission_id, 'duplicate', true);
  end if;

  insert into public.feedback_submission_answers (submission_id, field_key, value)
  select submission_id, k, _answers -> k
  from jsonb_object_keys(_answers) k;

  return jsonb_build_object('submission_id', submission_id, 'duplicate', false);
end;
$$;

revoke all on function public.public_submit_feedback(text, jsonb, text) from public;
grant execute on function public.public_submit_feedback(text, jsonb, text) to anon, authenticated, service_role;

-- Down:
-- drop function if exists public.public_submit_feedback(text, jsonb, text);
-- drop function if exists public.public_feedback_invitation(text, text);
-- drop function if exists public.public_get_feedback_form(text);
-- drop function if exists public.feedback_form_is_open(uuid);
-- drop table if exists public.feedback_submission_answers;
-- drop table if exists public.feedback_submissions;
-- alter table public.feedback_forms drop constraint if exists feedback_forms_published_version_fk;
-- drop table if exists public.feedback_form_versions;
-- drop table if exists public.feedback_form_fields;
-- drop table if exists public.feedback_forms;
-- drop type if exists public.feedback_field_type;
-- drop type if exists public.feedback_form_status;
