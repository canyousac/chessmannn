-- Feedback forms: remove versioning and drafts completely.
--
-- Organizers now edit and save a form like event details: the live
-- feedback_forms row + feedback_form_fields ARE what participants see and what
-- submissions are validated against. There is no draft state and no published
-- snapshot. Past answers are stored by field key, so they stay readable.
-- Run after 20261020000100 and 20261021000000.

-- 1. No drafts: every form is open unless the organizer closes it.
update public.feedback_forms set status = 'published' where status = 'draft';
alter table public.feedback_forms alter column status set default 'published';

-- 2. Detach submissions from version snapshots.
alter table public.feedback_submissions drop column if exists version_id;

-- 3. Drop the snapshot pointer, counter and table.
alter table public.feedback_forms drop constraint if exists feedback_forms_published_version_fk;
alter table public.feedback_forms drop column if exists published_version_id;
alter table public.feedback_forms drop column if exists version;
drop table if exists public.feedback_form_versions;

-- 4. Live field definition in the same shape the app uses.
create or replace function public.feedback_form_live_fields(_form_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'key', ff.field_key,
    'label', ff.label,
    'helpText', ff.help_text,
    'type', ff.field_type,
    'required', ff.is_required
  )) || jsonb_build_object('config', coalesce(ff.config, '{}'::jsonb))
  order by ff.position), '[]'::jsonb)
  from public.feedback_form_fields ff
  where ff.form_id = _form_id;
$$;

revoke all on function public.feedback_form_live_fields(uuid) from public;
grant execute on function public.feedback_form_live_fields(uuid) to service_role;

-- 5. Open = not closed, and the event/tournament has finished.
create or replace function public.feedback_form_is_open(_form_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce((
    select f.status <> 'closed'
       and (
         (f.event_id is not null
           and exists (
             select 1 from public.events e
             where e.id = f.event_id and e.status in ('completed', 'archived'))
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

-- 6. Public read: live form.
create or replace function public.public_get_feedback_form(_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f public.feedback_forms%rowtype;
begin
  select * into f from public.feedback_forms where public_token = _token;
  if not found or not public.feedback_form_is_open(f.id) then
    raise exception 'FEEDBACK_UNAVAILABLE' using errcode = 'no_data_found';
  end if;

  return jsonb_build_object(
    'form_id', f.id,
    'title', f.title,
    'description', f.description,
    'thank_you_message', f.thank_you_message,
    'is_anonymous', f.is_anonymous,
    'fields', public.feedback_form_live_fields(f.id),
    'display_options', f.display_options
  );
end;
$$;

revoke all on function public.public_get_feedback_form(text) from public;
grant execute on function public.public_get_feedback_form(text) to anon, authenticated, service_role;

-- 7. Public submit: validate against the live fields.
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
  live_fields jsonb;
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

  live_fields := public.feedback_form_live_fields(f.id);

  if jsonb_typeof(_answers) <> 'object' or pg_column_size(_answers) > 65536 then
    raise exception 'FEEDBACK_INVALID' using errcode = 'check_violation';
  end if;

  respondent := case when f.is_anonymous then null else auth.uid() end;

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

  for field in select value from jsonb_array_elements(live_fields) loop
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

  if exists (
    select 1 from jsonb_object_keys(_answers) k
    where not exists (
      select 1 from jsonb_array_elements(live_fields) fd
      where fd ->> 'key' = k and fd ->> 'type' <> 'section_heading'
    )
  ) then
    raise exception 'FEEDBACK_INVALID' using errcode = 'check_violation';
  end if;

  insert into public.feedback_submissions (form_id, respondent_user_id, client_token)
  values (f.id, respondent, nullif(trim(coalesce(_client_token, '')), ''))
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
