-- Migration: 0029 - payment reporting + performance hardening (Phase 3.6 / ADR-0028 §7)
-- Purpose: one pre-aggregated read behind every payment report and analytics
-- widget, plus the indexes the organizer inbox needs at 10,000 payments.
-- Additive only: no column is dropped, no existing function is redefined, and
-- neither the payment state machine nor the registration workflow is touched.
--
-- What this adds:
--   * indexes  registration_payments(tournament_id, status),
--              registration_payments(tournament_id, ocr_status),
--              registration_payments(tournament_id, verified_at)
--   * function public.organizer_payment_report(uuid, int) -> jsonb
--
-- Reporting is derived on read (ADR-0003): nothing is stored, nothing is
-- cached, and the full payment table is never shipped to a browser. The
-- confidence buckets below mirror src/lib/payment/verification.ts exactly
-- (high >= 95, review >= 80, low > 0, none = never ran). If those constants
-- move, this function moves with them in the same change.

-- ---------------------------------------------------------------------------
-- 1. Indexes for the organizer inbox and the report aggregate
-- ---------------------------------------------------------------------------
-- The inbox always filters by tournament + status, so that pair leads. The
-- existing (tournament_id, submitted_at desc) index keeps serving the default
-- sort; these two cover the tab counts, the OCR filter and the turnaround scan.

create index if not exists registration_payments_tournament_status_idx
  on public.registration_payments(tournament_id, status);

create index if not exists registration_payments_tournament_ocr_status_idx
  on public.registration_payments(tournament_id, ocr_status);

create index if not exists registration_payments_tournament_verified_at_idx
  on public.registration_payments(tournament_id, verified_at desc)
  where verified_at is not null;

-- ---------------------------------------------------------------------------
-- 2. The single reporting aggregate
-- ---------------------------------------------------------------------------
-- security invoker: RLS on registration_payments decides who may read this,
-- exactly as it does for the inbox. There is no privileged path here.

create or replace function public.organizer_payment_report(
  _tournament_id uuid,
  _days int default 30
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  days int := least(greatest(coalesce(_days, 30), 1), 365);
  entry_fee numeric := 0;
  currency text := 'INR';
  status_counts jsonb;
  amount_by_status jsonb;
  confidence_counts jsonb;
  ocr_status_counts jsonb;
  app_counts jsonb;
  trend jsonb;
  total bigint := 0;
  reupload_requested bigint := 0;
  decided bigint := 0;
  turnaround jsonb;
  confidence_average numeric;
begin
  select coalesce(s.entry_fee, 0), coalesce(s.currency, 'INR')
    into entry_fee, currency
  from public.tournament_payment_settings s
  where s.tournament_id = _tournament_id
  limit 1;

  entry_fee := coalesce(entry_fee, 0);
  currency := coalesce(currency, 'INR');

  select
    coalesce(jsonb_object_agg(t.status, t.n) filter (where t.status is not null), '{}'::jsonb),
    coalesce(jsonb_object_agg(t.status, t.amount) filter (where t.status is not null), '{}'::jsonb),
    coalesce(sum(t.n), 0)
    into status_counts, amount_by_status, total
  from (
    select p.status::text as status, count(*) as n, coalesce(sum(p.amount), 0) as amount
    from public.registration_payments p
    where p.tournament_id = _tournament_id
    group by p.status
  ) t;

  select
    coalesce(jsonb_object_agg(t.bucket, t.n), '{}'::jsonb)
    into confidence_counts
  from (
    select
      case
        when p.ocr_confidence is null then 'none'
        when p.ocr_confidence >= 95 then 'high'
        when p.ocr_confidence >= 80 then 'review'
        else 'low'
      end as bucket,
      count(*) as n
    from public.registration_payments p
    where p.tournament_id = _tournament_id
    group by 1
  ) t;

  select round(avg(p.ocr_confidence)::numeric, 2)
    into confidence_average
  from public.registration_payments p
  where p.tournament_id = _tournament_id
    and p.ocr_confidence is not null;

  select coalesce(jsonb_object_agg(t.ocr_status, t.n) filter (where t.ocr_status is not null),
                  '{}'::jsonb)
    into ocr_status_counts
  from (
    select p.ocr_status::text as ocr_status, count(*) as n
    from public.registration_payments p
    where p.tournament_id = _tournament_id
    group by p.ocr_status
  ) t;

  select coalesce(jsonb_object_agg(t.app, t.n) filter (where t.app is not null), '{}'::jsonb)
    into app_counts
  from (
    select p.ocr_payment_app as app, count(*) as n
    from public.registration_payments p
    where p.tournament_id = _tournament_id
      and p.ocr_payment_app is not null
    group by p.ocr_payment_app
  ) t;

  select count(*)
    into reupload_requested
  from public.registration_payments p
  where p.tournament_id = _tournament_id
    and p.reupload_requested_at is not null;

  -- Turnaround: submission -> organizer decision, in seconds. Only decided
  -- payments participate; a pending payment has no turnaround yet and must not
  -- be counted as a fast one.
  select
    count(*),
    jsonb_build_object(
      'average', round(avg(seconds)::numeric, 2),
      'median', round(percentile_cont(0.5) within group (order by seconds)::numeric, 2),
      'fastest', round(min(seconds)::numeric, 2),
      'slowest', round(max(seconds)::numeric, 2)
    )
    into decided, turnaround
  from (
    select extract(epoch from (p.verified_at - p.submitted_at)) as seconds
    from public.registration_payments p
    where p.tournament_id = _tournament_id
      and p.verified_at is not null
      and p.status in ('approved', 'rejected')
      and p.verified_at >= p.submitted_at
  ) decisions;

  -- Only the requested window is aggregated; gap days are filled by
  -- buildPaymentTrendReport so the payload stays proportional to activity.
  select coalesce(jsonb_agg(t order by t ->> 'date'), '[]'::jsonb)
    into trend
  from (
    select jsonb_build_object(
             'date', to_char(date_trunc('day', p.submitted_at at time zone 'UTC'), 'YYYY-MM-DD'),
             'submitted', count(*),
             'approved', count(*) filter (where p.status = 'approved'),
             'rejected', count(*) filter (where p.status = 'rejected'),
             'amount', coalesce(sum(p.amount) filter (where p.status = 'approved'), 0),
             'confidence', round(avg(p.ocr_confidence)::numeric, 2)
           ) as t
    from public.registration_payments p
    where p.tournament_id = _tournament_id
      and p.submitted_at >= (now() - make_interval(days => days))
    group by date_trunc('day', p.submitted_at at time zone 'UTC')
  ) days_agg;

  return jsonb_build_object(
    'entry_fee', entry_fee,
    'currency', currency,
    'total', total,
    'status_counts', status_counts,
    'amount_by_status', amount_by_status,
    'confidence_counts', confidence_counts,
    'confidence_average', confidence_average,
    'ocr_status_counts', ocr_status_counts,
    'payment_app_counts', app_counts,
    'reupload_requested', reupload_requested,
    'decided', decided,
    'turnaround', coalesce(turnaround, '{}'::jsonb),
    'trend', trend
  );
end;
$$;

revoke all on function public.organizer_payment_report(uuid, int) from public;
grant execute on function public.organizer_payment_report(uuid, int)
  to authenticated, service_role;

-- Down:
-- drop function if exists public.organizer_payment_report(uuid, int);
-- drop index if exists public.registration_payments_tournament_verified_at_idx;
-- drop index if exists public.registration_payments_tournament_ocr_status_idx;
-- drop index if exists public.registration_payments_tournament_status_idx;
