-- Temporarily allow any authenticated ChessManager user to request an eligible
-- academy tournament listing. This migration is prepared for review and is not applied.
begin;

create or replace function public.academy_request_homepage_listing(_tournament_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  _academy_id uuid;
  _submission_id uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  select t.organization_id
    into _academy_id
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
   where t.id = _tournament_id
     and o.kind::text = 'academy';

  if not found then
    raise exception using errcode = 'P0001', message = 'tournament_not_eligible';
  end if;

  insert into public.tournament_homepage_submissions(tournament_id, academy_id, requested_by)
  values (_tournament_id, _academy_id, auth.uid())
  on conflict (tournament_id) where status in ('pending','changes_requested','approved') do nothing
  returning id into _submission_id;

  if _submission_id is null then
    raise exception using errcode = 'P0001', message = 'active_submission_exists';
  end if;

  perform public.homepage_listing_append_history(_submission_id, 'submitted', auth.uid(), '{}'::jsonb);
  return _submission_id;
end;
$$;

revoke all on function public.academy_request_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_request_homepage_listing(uuid) to authenticated;

-- Let submitters see their own request without broadening access to other
-- submissions or the internal admin_notes/review fields.
create policy tournament_homepage_submission_read_requester
  on public.tournament_homepage_submissions
  for select to authenticated
  using (requested_by = auth.uid());

create policy tournament_homepage_history_read_requester
  on public.tournament_homepage_submission_history
  for select to authenticated
  using (
    exists (
      select 1
        from public.tournament_homepage_submissions s
       where s.id = submission_id
         and s.requested_by = auth.uid()
    )
  );

-- The submission status endpoint is needed to show a request CTA to any
-- authenticated user, while returning existing records only to their
-- submitter or current academy members. It reveals no admin_notes field.
create or replace function public.academy_homepage_submission(_tournament_id uuid)
returns table(
  id uuid, tournament_id uuid, status text, publication_state text,
  requested_at timestamptz, reviewed_at timestamptz, rejection_reason text,
  display_from timestamptz, display_until timestamptz, published_at timestamptz,
  withdrawn_at timestamptz, history jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  _academy_id uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  select t.organization_id
    into _academy_id
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
   where t.id = _tournament_id
     and o.kind::text = 'academy';

  if not found then
    raise exception using errcode = 'P0001', message = 'tournament_not_eligible';
  end if;

  return query
  select s.id, s.tournament_id, s.status, s.publication_state,
    s.requested_at, s.reviewed_at, s.rejection_reason,
    s.display_from, s.display_until, s.published_at, s.withdrawn_at,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', h.action,
        'occurred_at', h.occurred_at,
        'reason', h.metadata ->> 'reason'
      ) order by h.occurred_at desc)
      from public.tournament_homepage_submission_history h
      where h.submission_id = s.id
    ), '[]'::jsonb)
  from public.tournament_homepage_submissions s
  where s.tournament_id = _tournament_id
    and s.academy_id = _academy_id
    and (
      s.requested_by = auth.uid()
      or public.is_org_member(_academy_id, 'member')
    )
  order by s.created_at desc
  limit 1;
end;
$$;

revoke all on function public.academy_homepage_submission(uuid) from public, anon;
grant execute on function public.academy_homepage_submission(uuid) to authenticated;

commit;
