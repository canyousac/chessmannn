# PayU: several transactions under one reference — review notes

Status: implemented and tested locally. NOT applied to production, NOT deployed.

## Evidence
- PayU report, 23 Oct 2026: references `CM98ce…A1` and `CMbee…A1` each carry 3 PayU
  transaction ids (mihpayid) 13–66 s apart.
- Read-only `verify_payment` for those references returned exactly one record each:
  the latest mihpayid. Earlier mihpayids are invisible to it.
- Read-only `check_payment` (by mihpayid) returns the record for one specific
  transaction, including its txnid.
- `CM98ce71b4359f42299d0eA2`: PayU reports `status=failure, unmappedstatus=bounced`
  (E408), amount 350.00, mihpayid 31452547839. The existing mapping already treats
  this as failed; the payment stayed `submitted/initiated` because nothing ran the
  status check — a bounced transaction produces no return to ChessManager, and the
  status check only ran when the customer came back.

## Changes
| Area | Change |
|---|---|
| `src/lib/payment/payu/response.ts` | `classifyPayuStatus` (success, failure, bounced, dropped, cancelled, pending, unknown); `payuOutcome` built on it; `check_payment` request/parse helpers. Unknown is never failed. |
| `src/lib/payment/payu/reference.ts` | `resolvePayuReference`: any verified success → paid; extra successes → refund review; any pending/unknown/amount mismatch → pending; only all-final-failure → failed. |
| `payuReturn.server.ts` | When the callback's mihpayid differs from verify_payment's latest, verify it with check_payment. Unverifiable callback + failed latest → pending. Extra successes applied as separate events (DB flags duplicate_capture). Records each mihpayid. |
| `payuReconcile.server.ts` | Re-checks every known mihpayid of the reference. Any unverifiable known transaction blocks a failure close. |
| `payuSweep.server.ts`, `/api/public/payu-reconcile` | Scheduled sweep (CRON_SECRET) running the same status check for PayU payments quiet ≥ 15 min, 25 per run. |
| Migration `20261026000000` (still unapplied) | duplicate_capture now also covers a second mihpayid under the same reference. |
| Migration `20261027000000` | `registration_payment_gateway_transactions` + `payu_record_gateway_transaction` (service_role only, monotonic state). |
| Backfill `20261027000100` | Idempotent, from audit events; ambiguous rows stored as `unknown`. |
| `src/lib/payment/gatewayMessages.ts` | Waiting/paid wording moved out of the server PayU folder (fixes the 2 browser-isolation tests). |

## Not established / open questions for PayU
1. Is the hosted-page retry what created repeated mihpayids? Needs Vercel logs for
   23 Oct 17:30–17:34 and 21:42–21:45 IST (`[payu.checkout]` entries). Not available here.
2. Can hosted-checkout retry be disabled per merchant, and what does the customer see?
3. Does PayU send a webhook for every mihpayid, or only the last?
4. Is there a documented API listing all mihpayids for one txnid?
5. Can a bounced/dropped transaction later become success (documented window)?

## Production order (needs separate approval)
1. Apply `20261026000000`, then `20261027000000`.
2. Run attempts backfill, then gateway-transactions backfill; review the report queries.
3. Deploy code (works before the migrations too: missing table/RPC → previous behaviour).
4. Schedule `/api/public/payu-reconcile` (Vercel Cron on Pro can run every 15 min; Hobby allows daily only).
5. Watch `[payu.reconcile]`, `[payu.sweep]`, `duplicateCaptures`.

## Rollback
- Code: redeploy previous build.
- DB: `drop function public.payu_record_gateway_transaction(text,text,text,numeric,text);`
  `drop table public.registration_payment_gateway_transactions;` then the rollback
  at the bottom of `20261026000000`. Payment rows are never modified by these objects.
