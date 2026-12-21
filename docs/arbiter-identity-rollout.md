# Arbiter identity migration — staging validation and rollout

Migration: `db/migrations/20261107000000_arbiter_record_identity.sql`
Rollback: `db/rollbacks/20261107000000_arbiter_record_identity_down.sql`
Validation: `tests/academy/arbiter-identity-staging.test.ts` (disposable in-memory PostgreSQL, mocked email)

## What was validated (in-memory database)

- Backfill keeps Arbiter IDs, Auth accounts, owner/admin/member rows, grants, permissions, expiry,
  revocation times, audit history, contacts and email history.
- Orphaned access rows abort the whole migration and leave the database unchanged.
- New foreign keys and the one-record-per-account-per-academy rule are enforced.
- Edits (new email, same-academy owner, another academy's owner), conflict rejection, concurrent saves,
  Remove and permanent retire behave as specified without touching global accounts.
- Rollback restores legacy memberships, foreign keys, policies and function bodies, preserving data.
  It moves a re-linked record onto its linked account, and refuses (changing nothing) when a record is
  linked to staff in the same academy, since the legacy model cannot represent that.

Not validated: a real hosted staging project (none was available), real Auth/RLS on hosted
PostgreSQL, invitation e-mail delivery, and production data volumes.

## Production rollout

See `docs/arbiter-identity-production-runbook.md` for the reviewed order, preflight and
verification SQL, stopping conditions and rollback limits. Deploy the current app version before
the last migration, not after.
