# Scheduled round starts

After publishing, the organizer can choose 5, 10, or custom whole minutes after the publication time. Closing the popup without scheduling leaves manual start unchanged. The existing Start round button can start early. Changing the delay still measures from publication; an elapsed deadline starts on the next reconciliation. Undo publish, manual start, and leaving the published phase clear the deadline in the database.

## External database rollout

Apply `db/migrations/20261027000000_round_auto_start.sql` to the existing external Supabase database before using scheduling. This additive migration uses the existing round grants/RLS; no Cloud provisioning or access-policy changes are required. A rollback is provided under `db/rollbacks/` (it removes pending schedules).

## Unattended starts on Vercel

The existing `/api/public/rounds-auto-complete` endpoint now reconciles both starts and completions. Configure a recurring external scheduler to call it at least every minute with `Authorization: Bearer <CRON_SECRET>`; supply the same private secret (at least 16 characters) in Vercel environment variables. Do not put this secret in browser configuration or source control. Vercel Hobby's daily cron cadence is not suitable for minute-level round starts; use a scheduler/hosting plan with the required cadence. No cron entry is added that would prevent Hobby deployments.

The open Rounds page reconciles at the countdown deadline and polls every 15 seconds while schedules exist. With the page closed, start time depends on scheduler cadence. Returning to the page reconciles overdue schedules. Browser timers alone do not guarantee unattended starting.

## Verification

`tests/results/round-auto-start.test.ts` covers the exact preset/custom deadlines, due and early manual starts, duplicate protection, cancellation, authorization denial, and migration/rollback execution against isolated PGlite. Production migration application, scheduler installation, and authenticated live round publishing require the external environment and are not certified by isolated tests.