-- Feedback forms: FormsLab-style display options (additive, safe to re-run).
--
-- Adds a nullable jsonb `display_options` to the draft form and to each
-- immutable published version, and returns it from the public read RPC.
-- Existing forms/versions keep NULL, which the app reads as the defaults
-- (title shown, all questions on one page) — so no published form or
-- submission changes meaning. Answer validation is untouched.

alter table public.feedback_forms
  add column if not exists display_options jsonb;
alter table public.feedback_form_versions
  add column if not exists display_options jsonb;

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
    'fields', v.fields,
    'display_options', v.display_options
  );
end;
$$;

revoke all on function public.public_get_feedback_form(text) from public;
grant execute on function public.public_get_feedback_form(text) to anon, authenticated, service_role;

-- Rollback:
-- alter table public.feedback_form_versions drop column if exists display_options;
-- alter table public.feedback_forms drop column if exists display_options;
-- (then re-run public_get_feedback_form from 20261020000100)
