-- ONE-TIME BACKFILL — FOR REVIEW. NOT a migration; NOT applied automatically.
--
-- Why: registrations_sync_event_entries (20260886000000) only fires on a
-- TRANSITION into 'approved'. Parents approved before that migration (e.g.
-- REG-000089) never transition again, so their entries (e.g. #90) stay pending.
--
-- What: for every live, approved event-level parent, approve its live entries
-- still in 'pending' / 'payment_pending' through the EXISTING
-- registration_apply_approval (numbering, player, tournament enrolment,
-- 'approved' audit event). Exactly the rule the trigger applies.
--
-- Does NOT: insert registrations, touch registration_payments, move payments,
-- touch waitlisted/rejected/withdrawn/cancelled/approved entries.
--
-- Idempotent: a second run finds no pending entries and changes nothing.
--
-- Run in the Supabase SQL editor. Step 1 is a read-only preview.

-- 1. Preview (read only)
select c.id as entry_id, c.sequence, c.status as entry_status,
       p.registration_number as parent_number, p.status as parent_status
  from public.registrations c
  join public.registrations p on p.id = c.parent_registration_id
 where p.status = 'approved'
   and p.parent_registration_id is null
   and p.tournament_id is null
   and p.deleted_at is null
   and c.deleted_at is null
   and c.status in ('pending', 'payment_pending')
 order by c.sequence;

-- 2. Apply (one transaction)
begin;

do $$
declare
  entry record;
  applied int := 0;
begin
  for entry in
    select c.id
      from public.registrations c
      join public.registrations p on p.id = c.parent_registration_id
     where p.status = 'approved'
       and p.parent_registration_id is null
       and p.tournament_id is null
       and p.deleted_at is null
       and c.deleted_at is null
       and c.status in ('pending', 'payment_pending')
     order by c.sequence
     for update of c
  loop
    perform public.registration_apply_approval(entry.id, 'parent_approved', null);
    applied := applied + 1;
  end loop;
  raise notice 'event entry backfill: % entr(y/ies) approved', applied;
end $$;

commit;
