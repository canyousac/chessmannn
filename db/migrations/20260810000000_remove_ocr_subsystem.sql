-- Migration: 0033 - remove the OCR subsystem (ADR-0033)
-- Purpose: payment proofs are read by a human. The automated screenshot
-- extraction subsystem is removed from the product: its columns, enum,
-- indexes, RPC and every aggregate that reported on it are dropped.
--
-- Idempotent and forward-only. The payment screenshot upload workflow,
-- the payment state machine and the organizer decision path are untouched.

-- ---------------------------------------------------------------------------
-- 1. Drop the OCR RPC and OCR-only indexes
-- ---------------------------------------------------------------------------

drop function if exists public.public_record_payment_ocr(text, jsonb);
drop function if exists public.public_record_payment_ocr(uuid, jsonb);
drop index if exists public.registration_payments_tournament_ocr_status_idx;
drop index if exists public.registration_payments_org_ocr_confidence_idx;

-- ---------------------------------------------------------------------------
-- 2. Drop the OCR columns
-- ---------------------------------------------------------------------------

alter table public.registration_payments
  drop column if exists ocr_status,
  drop column if exists ocr_payload,
  drop column if exists ocr_report,
  drop column if exists ocr_corrections,
  drop column if exists ocr_confidence,
  drop column if exists ocr_payment_app,
  drop column if exists ocr_amount,
  drop column if exists ocr_utr;

drop type if exists public.payment_ocr_status;

-- ---------------------------------------------------------------------------
-- 3. Drop 'ocr' from registration_source
-- ---------------------------------------------------------------------------
-- Postgres cannot remove an enum label, so the type is rebuilt. No row can
-- carry 'ocr' any more: OCR never became an intake path.

do $$
begin
  if exists (
    select 1
    from pg_type t
    join pg_enum e on e.enumtypid = t.oid
    where t.typname = 'registration_source' and e.enumlabel = 'ocr'
  ) then
    update public.registrations set source = 'organizer' where source::text = 'ocr';

    alter type public.registration_source rename to registration_source_old;
    create type public.registration_source as enum ('public', 'organizer', 'import');

    alter table public.registrations
      alter column source drop default,
      alter column source type public.registration_source
        using source::text::public.registration_source,
      alter column source set default 'public';

    drop type public.registration_source_old;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 4. Rebuild the reporting aggregate without OCR
-- ---------------------------------------------------------------------------
-- Same contract as before minus every OCR key: confidence_counts,
-- confidence_average, ocr_status_counts, payment_app_counts and the per-day
-- 'confidence' value are gone. security invoker: RLS still decides who reads.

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
  trend jsonb;
  total bigint := 0;
  reupload_requested bigint := 0;
  decided bigint := 0;
  turnaround jsonb;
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

  select count(*)
    into reupload_requested
  from public.registration_payments p
  where p.tournament_id = _tournament_id
    and p.reupload_requested_at is not null;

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

  select coalesce(jsonb_agg(t order by t ->> 'date'), '[]'::jsonb)
    into trend
  from (
    select jsonb_build_object(
             'date', to_char(date_trunc('day', p.submitted_at at time zone 'UTC'), 'YYYY-MM-DD'),
             'submitted', count(*),
             'approved', count(*) filter (where p.status = 'approved'),
             'rejected', count(*) filter (where p.status = 'rejected'),
             'amount', coalesce(sum(p.amount) filter (where p.status = 'approved'), 0)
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

-- Down: OCR is intentionally removed from the product; there is no down path.
