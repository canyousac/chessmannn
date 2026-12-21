# Arbiter contact editing and access emails

## Rollout approval required

Do **not** apply production SQL or deploy until the owner reviews and approves it.
Apply `db/migrations/20261105000000_orbiter_contact_notifications.sql` to a backed-up staging database first, using the existing external Supabase deployment process. No Lovable Cloud migration or connector is needed; existing Resend configuration is unchanged.

The additive migration adds organization-local contact overrides, a delivery-attempt ledger, three authorized RPCs, an invitation collision trigger, and the new audit action. It does not change authentication email, user ID, access rows, permissions, expiry, revocation or existing audit rows. New tables have explicit grants and admin-scoped RLS; delivery finalization is service-role-only. Missing migration: ordinary staff reads retain the existing directory, but edits fail and email sends report failure; install the migration before releasing these features.

## Ownership and sign-in

**Edit details** changes the organizer's contact name and notification email, not the verified login identity. The directory immediately uses these overrides. Corrections reject another Auth account, another academy contact, or a pending invitation using the normalized address. Pending-invitation writes use a collision trigger and shared transaction lock. Contact edits never create or claim invitations or move memberships. Legacy pending invitations still use their existing workflow and are not editable using this UUID-based contact action.

If a contact address differs from the Auth email, the recipient is explicitly told to use their existing verified account. Correcting a typo is **not** an account-recovery mechanism. A person who cannot access the original account still needs the established verified email-change/account-recovery process; ownership is never silently transferred to whoever owns the corrected address.

## Email behavior

- First grant, added access, corrected address and explicit resend use the existing server-only Resend transport and ChessManager template.
- Corrected notifications go only to the new contact address. No password or sensitive token is in any email. New/uninitialized accounts get Forgot password instructions, while temporary credentials remain in the existing organizer-only handover panel.
- Names and current live event/tournament assignments come from authorized server reads, never client-supplied assignment lists. Added-access notices include the current live assignment set.
- Removed/inactive arbiters and arbiters without any live assignments can have contact details corrected, but do not receive an active-access invitation. Their edit is preserved and this delivery limitation is reported; the resend control is disabled until they have live access.
- Resend accepted means provider acceptance, not inbox delivery. The access card displays the latest recorded delivery state; failures never roll back edits or access.
- A database-reserved attempt prevents overlapping clicks and applies a 60-second accidental-send guard. Failed/ambiguous retries reuse their provider key when destination, contact revision and assignment fingerprint are unchanged. Explicit resends after acceptance get a fresh key after the guard. Corrections to a different address are not suppressed by a recent email to the old address.
- Email ledger records include recipient, state, timestamps and bounded error text. They contain no passwords. If recording the final status fails, the attempt remains awaiting confirmation and retains its retry key.

## Deployment configuration

Keep `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and external database service credentials server-only. Quote the sender value if it contains spaces or angle brackets. Configure `APP_BASE_URL` to the production HTTPS origin for sign-in links. The Resend sender domain must already be verified. No real message was sent during implementation.

## Verification checklist

1. Apply the migration to staging and verify admin access versus non-admin denial.
2. Sign in as an organizer, grant an arbiter live access, and check provider acceptance and inbox receipt.
3. Correct its contact email; reopen the card and verify name/address, UUID, assignments, permissions, expiry, revocation and audit history.
4. Verify collisions with another account, contact and pending invitation.
5. Simulate a delivery failure, retry after the guard, then explicitly resend an accepted message; confirm no duplicate grants.
6. Verify a recipient with an unchanged account can sign in and see only assigned records. A different contact address alone must never grant sign-in access.
7. Run academy tests and lint, check automatic TypeScript/build diagnostics, and run the Vercel target build in deployment CI before production rollout.

Implementation files: the migration above; `src/services/academy/academy.functions.ts`, `orbiter-details.ts`, `orbiter-notifications.server.ts`, `orbiter-email.ts`, `orbiter-email.server.ts`, `audit-events.ts`; `src/components/academy/OrbiterDetailsDialog.tsx`; `src/routes/_authenticated/admin.staff.tsx`; academy contact/email/security tests; root `AGENTS.md` and `roadmap.md`.

## Implementation verification results

- Academy regression suite: 304 tests passed, plus 3 server-notification tests passed (307 total).
- ESLint: 0 errors, 55 pre-existing fast-refresh warnings.
- Automatic production-build report: `build OK` after the changes.
- Standalone TypeScript diagnostics were not exposed separately; do not treat the build result as independent TypeScript certification.
- Browser check: signed-out `/admin/staff` redirects to `/auth` with no page errors. Authenticated contact editing and real inbox delivery were not verified: this project uses external authentication and no test session or staging database is available.
- No production migration, real email send, GitHub push or Vercel deployment was performed. Vercel-target certification remains a deployment-CI check.
## Initial password setup on contact correction

`src/services/academy/orbiter-setup-status.ts` decides setup status from server-read evidence (service role, after admin authorization): membership `must_change_password`, any `orbiter_password_changed` audit event (written only by the user's own authenticated RPC), Auth `last_sign_in_at`, other academy memberships and identity providers.

- **pending** (all must hold): flag set, no recorded change, never signed in, no other memberships, email identity only. A correction first moves the SAME Auth user's sign-in email to the corrected address (`updateUserById`, same user ID; rejected if another account holds it), then sends a **setup invitation** there: a single-use, expiring recovery link for that address, telling the arbiter to sign in with it. If the Auth update fails nothing is sent; if the link fails after the update, the organizer is told the sign-in email changed and to use Resend. Generating a new link invalidates the previous one. The idempotency key includes the attempt and link hash.
- **complete**: a recorded self-service change, or a sign-in with the flag cleared. Only the contact-correction notice is sent; password help uses the existing recovery flow.
- **unknown**: any contradictory or unreadable evidence. No setup invitation; the organizer sees "Setup status unknown" with next steps (Reset password handover, or Forgot password with the sign-in email).

No migration is required. Reservation, 60-second guard, retries and ledger are unchanged. After a successful reset-link password change, the reset page calls `completeRecoveryPasswordSetup`, which accepts only recovery/OTP-link sessions and clears the caller's own `must_change_password` flags through `academy_complete_password_change` (recording the audit event), so no second password screen appears.
