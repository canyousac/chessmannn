-- Migration: 0086 - sync event tournament entries on parent approval
-- Purpose: when an event-level parent registration (tournament_id null,
--          parent_registration_id null) becomes 'approved', approve its
--          tournament entries (child rows) through the EXISTING
--          registration_apply_approval, so each entry is enrolled, numbered
--          and shown as Approved.
--
-- Why a trigger: every approval path (manual approve, waitlist promote,
-- organizer_confirm_registration, organizer_decide_payment, the shared
-- gateway webhook processor used by PayU and Cashfree) ends in
-- registration_apply_approval setting status = 'approved'. Hooking the
-- status TRANSITION covers all of them without touching any payment code.
--
-- Safety:
--   * Fires only on a real transition into 'approved' (old.status <> 'approved'),
--     so repeated webhooks / confirmations do nothing.
--   * Only children in 'pending' or 'payment_pending' are approved; already
--     approved/checked-in, waitlisted (capacity), rejected, withdrawn,
--     cancelled and soft-deleted entries are left untouched.
--   * No payment rows are created or read; the parent stays the payment owner.
--   * No rows are inserted into registrations; parent linkage is unchanged.
--   * Existing data is NOT backfilled.
--
-- Down:
--   drop trigger if exists registrations_sync_event_entries on public.registrations;
--   drop function if exists public.registrations_sync_event_entries();

create or replace function public.registrations_sync_event_entries()
returns trigger
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  child record;
begin
  if new.status <> 'approved'
     or old.status = 'approved'
     or new.parent_registration_id is not null
     or new.tournament_id is not null
     or new.deleted_at is not null then
    return new;
  end if;

  for child in
    select id
      from public.registrations
     where parent_registration_id = new.id
       and deleted_at is null
       and status in ('pending', 'payment_pending')
     order by sequence
     for update
  loop
    perform public.registration_apply_approval(child.id, 'parent_approved', null);
  end loop;

  return new;
end;
$$;

revoke all on function public.registrations_sync_event_entries() from public;

drop trigger if exists registrations_sync_event_entries on public.registrations;
create trigger registrations_sync_event_entries
  after update of status on public.registrations
  for each row
  when (new.status = 'approved' and old.status is distinct from 'approved')
  execute function public.registrations_sync_event_entries();
