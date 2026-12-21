# Arbiter identity refactor — production runbook (direct to live, no staging)

Status: REVIEWED, NOT EXECUTED. No SQL in this file has been run against any hosted
database. Only the three migration files and the rollback were run, and only on a
disposable in-memory PGlite database with stubbed helper functions
(`tests/academy/arbiter-identity-staging.test.ts`). The preflight and verification
queries below are read-only and have **not** been executed anywhere.

## 1. Files and order

| # | File | Transaction | Re-runnable | Depends on |
|---|------|-------------|-------------|------------|
| 1 | `db/migrations/20261105000000_orbiter_contact_notifications.sql` | none in file — wrap it | mostly (`if not exists` / `or replace`) | orbiter foundation (`organization_members` with `status`, `must_change_password`; `academy_orbiter_invites`; `academy_audit_log`) |
| 2 | `db/migrations/20261106000000_orbiter_link_existing_account.sql` | none in file — wrap it | yes (`or replace` only) | #1 (contacts table, conflict hints) |
| 3 | `db/migrations/20261107000000_arbiter_record_identity.sql` | own `begin; … commit;` | **no** (plain `create table`, `create function`, `alter function … rename`) | #1 and #2, plus existing event-access functions (`apply_orbiter_target_assignment`, `assert_events_in_academy`, `orbiter_access_is_live`, …) |

Rollback (only for #3): `db/rollbacks/20261107000000_arbiter_record_identity_down.sql`.
#1 and #2 have no rollback file; they add tables/functions and change no existing rows.

## 2. Destructive operations, locks and risks

Destructive (all in #3, all inside one transaction):
- `delete from public.organization_members where role='orbiter'` — every Arbiter seat row is
  removed after being copied into `academy_arbiter_records`. Columns copied: organization_id,
  user_id, status, must_change_password, created_at, updated_at. Any other column on those rows
  (none exist per repo migrations) would be lost.
- Drops foreign keys `orbiter_tournament_access_user_id_fkey`,
  `academy_orbiter_contacts_user_id_fkey`, `academy_orbiter_email_attempts_user_id_fkey`
  (each was `on delete cascade` to `auth.users`). Replacements point at
  `academy_arbiter_records` with `on delete restrict`. Effect: deleting an Auth user no longer
  deletes their access history.
- Replaces RLS policies `orbiter_access_select`, `orbiter_permissions_select`.
- `revoke delete on orbiter_tournament_access, orbiter_permissions from authenticated`.
- Renames `academy_invite_orbiter` → `academy_invite_orbiter_legacy_identity` and
  `bootstrap_default_org` → `bootstrap_default_org_legacy_identity`, then creates new versions.
- Replaces ~20 functions including `is_org_member`, `academy_role`, `orbiter_has_permission`,
  which are used by RLS on many tables.

Locking:
- `alter table … drop/add constraint` takes ACCESS EXCLUSIVE / SHARE ROW EXCLUSIVE locks on
  `orbiter_tournament_access`, `academy_orbiter_contacts`, `academy_orbiter_email_attempts` and
  the referenced `academy_arbiter_records`; adding the FKs scans each table to validate.
- `create or replace function` on `is_org_member` and the access helpers, and the delete on
  `organization_members`, hold locks until `commit`. Organizer and Arbiter requests that touch these
  wait during the transaction. Expected short for small tables; not measured on production.
- Use `lock_timeout` (step 5) so the migration fails instead of queuing behind a long transaction.

Abort conditions built into #3 (whole transaction rolls back):
- Any `orbiter_tournament_access` row whose (organization, user) is not an `orbiter` seat.
- Adding the new FKs fails if any contact / email-attempt row has no Arbiter seat (preflight P6).
- The contact backfill fails on the `(organization_id, email)` unique key if an Arbiter's Auth
  email already belongs to another contact in that academy (preflight P7).
- Re-running #3 fails at `create table` (safe: nothing applied).

Known incompatibilities / not validated:
- Tests stubbed real production functions (`is_org_member`, `apply_orbiter_target_assignment`,
  `academy_invite_orbiter`, event checks). Event-level assignments, real RLS and real Auth were
  not exercised.
- `orbiter-notifications.server.ts` counts "other memberships" from `organization_members` only.
  After #3, Arbiter seats in other academies are no longer counted there, so that evidence signal
  is weaker for the "never-used account" check. Review before relying on sign-in-email moves.
- `loadAcademyMembership` shows the academy name as "Academy" for Arbiter-only users after #3.
- An application version older than this refactor reads Arbiter seats from
  `organization_members`; once #3 runs, those Arbiters lose access in that version.

## 3. Application version

Deploy the build of this project's current code (contains
`src/services/academy/arbiter-identity.ts`; academy tests 385/385, TypeScript, ESLint and the
production build passed on 2026-10-24). This version works both before and after #3: reads fall
back when the new table or functions are missing. Editing Arbiter details returns "Saving requires
the reviewed Arbiter identity migration" until #3 is applied. Deploy it **before** #3, not after;
the version currently live in production was not inspected.

## 4. Preflight SQL (read-only, not executed)

P1 — objects and signatures (`*_must_be_null` must be null; others non-null where noted):
```sql
select
  to_regclass('public.academy_orbiter_contacts')                         as contacts_table,
  to_regclass('public.academy_orbiter_email_attempts')                   as attempts_table,
  to_regclass('public.academy_arbiter_records')                          as records_table_must_be_null,
  to_regprocedure('public.academy_invite_orbiter(uuid,text,text,jsonb)')  as invite_fn_required,
  to_regprocedure('public.bootstrap_default_org(text)')                  as bootstrap_fn_required,
  to_regprocedure('public.academy_invite_orbiter_legacy_identity(uuid,text,text,jsonb)') as legacy_invite_must_be_null,
  to_regprocedure('public.bootstrap_default_org_legacy_identity(text)')  as legacy_bootstrap_must_be_null,
  to_regprocedure('public.academy_link_orbiter_existing_account(uuid,uuid,text)') as link_fn_from_06;
```
`contacts_table`/`link_fn_from_06` null means #1/#2 are not applied yet (expected on first run).

P2 — `organization_members` columns (must include `status`, `must_change_password`, `created_at`, `updated_at`):
```sql
select column_name, udt_name
from information_schema.columns
where table_schema = 'public' and table_name = 'organization_members'
order by ordinal_position;
```

P3 — helper functions #3 calls (each must be listed):
```sql
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('is_org_member','has_role','assert_academy_admin','orbiter_access_is_live',
    'assert_tournaments_in_academy','assert_events_in_academy','apply_orbiter_target_assignment',
    'academy_record_audit_event')
order by 1, 2;
```

P4 — orphaned access (must return 0 rows):
```sql
select a.id, a.organization_id, a.user_id, a.tournament_id, a.event_id, a.status
from public.orbiter_tournament_access a
where not exists (
  select 1 from public.organization_members m
  where m.organization_id = a.organization_id and m.user_id = a.user_id and m.role = 'orbiter');
```

P5 — baseline counts (save the output):
```sql
select
  (select count(*) from public.organization_members where role = 'orbiter')  as orbiter_seats,
  (select count(*) from public.organization_members where role <> 'orbiter') as staff_rows,
  (select count(*) from public.orbiter_tournament_access)                    as access_rows,
  (select count(*) from public.orbiter_tournament_access where revoked_at is not null) as revoked_rows,
  (select count(*) from public.orbiter_tournament_access where expires_at is not null) as expiring_rows,
  (select count(*) from public.orbiter_permissions)                          as permission_rows,
  (select count(*) from public.academy_audit_log)                            as audit_rows;
```
Also export the seat list for the record:
```sql
select organization_id, user_id, status, must_change_password, created_at, updated_at
from public.organization_members where role = 'orbiter' order by organization_id, user_id;
```

P6 — run **after #1**: contact / email rows without an Arbiter seat (must return 0 rows):
```sql
select 'contact' as kind, c.organization_id, c.user_id
from public.academy_orbiter_contacts c
where not exists (select 1 from public.organization_members m
  where m.organization_id = c.organization_id and m.user_id = c.user_id and m.role = 'orbiter')
union all
select 'email_attempt', e.organization_id, e.user_id
from public.academy_orbiter_email_attempts e
where not exists (select 1 from public.organization_members m
  where m.organization_id = e.organization_id and m.user_id = e.user_id and m.role = 'orbiter');
```

P7 — run **after #1**: contact-backfill email collisions (both must return 0 rows):
```sql
select m.organization_id, m.user_id, lower(btrim(u.email)) as email, c.user_id as existing_contact_user
from public.organization_members m
join auth.users u on u.id = m.user_id
join public.academy_orbiter_contacts c
  on c.organization_id = m.organization_id and c.email = lower(btrim(u.email)) and c.user_id <> m.user_id
where m.role = 'orbiter' and u.email is not null
  and not exists (select 1 from public.academy_orbiter_contacts c2
    where c2.organization_id = m.organization_id and c2.user_id = m.user_id);

select m.organization_id, lower(btrim(u.email)) as email, count(*) as seats
from public.organization_members m
join auth.users u on u.id = m.user_id
where m.role = 'orbiter' and u.email is not null
  and not exists (select 1 from public.academy_orbiter_contacts c2
    where c2.organization_id = m.organization_id and c2.user_id = m.user_id)
group by 1, 2 having count(*) > 1;
```

P8 — run **after #1**: foreign keys #3 expects to drop (names must match exactly):
```sql
select conrelid::regclass as table_name, conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where contype = 'f'
  and conrelid in ('public.orbiter_tournament_access'::regclass,
                   'public.academy_orbiter_contacts'::regclass,
                   'public.academy_orbiter_email_attempts'::regclass)
order by 1, 2;
```
Expected `user_id` FKs: `orbiter_tournament_access_user_id_fkey`,
`academy_orbiter_contacts_user_id_fkey`, `academy_orbiter_email_attempts_user_id_fkey`.
If a `user_id → auth.users` FK has any other name, #3 will keep it (it uses `drop … if exists`) — STOP.

P9 — long-running transactions (should be empty right before #3):
```sql
select pid, state, now() - xact_start as open_for, left(query, 120) as query
from pg_stat_activity
where datname = current_database() and xact_start is not null
  and now() - xact_start > interval '1 minute';
```

## 5. Execution checklist

0. Take a backup / note a point-in-time-recovery timestamp. Choose a quiet period. No emails are
   sent by any migration.
1. Run P1–P5. STOP if: `records_table_must_be_null` or a `legacy_*` value is non-null; an invite
   or bootstrap function is missing; P2 lacks a required column; P3 misses a function; P4 returns rows.
2. Apply #1 wrapped:
   `begin;` + file contents + `commit;`. STOP on any error (transaction rolls back).
   Verify: `select to_regclass('public.academy_orbiter_contacts'), to_regclass('public.academy_orbiter_email_attempts'), to_regprocedure('public.academy_begin_orbiter_email(uuid,uuid,text)'), (select count(*) from pg_trigger where tgname = 'orbiter_invite_contact_collision');`
   — all non-null and count 1, else STOP.
3. Apply #2 wrapped the same way. STOP on error.
   Verify: `select to_regprocedure('public.academy_link_orbiter_existing_account(uuid,uuid,text)'), to_regprocedure('public.academy_update_orbiter_details(uuid,uuid,text,text)');` — both non-null, else STOP.
4. Run P6, P7, P8. STOP if P6/P7 return rows or P8 names differ. Re-run P4 and P5.
5. Deploy the application version from section 3 and confirm it loads. Then run P9; STOP if it lists
   transactions. Apply #3 in one run, prefixed with:
   `set lock_timeout = '5s'; set statement_timeout = '120s';`
   followed by the file contents (it contains its own `begin;`/`commit;`). On a lock-timeout or any
   error, nothing is applied; investigate before retrying.
6. Run the post-migration verification (section 6). STOP and consider rollback on any mismatch.
7. Smoke test in the app: Arbiter signs in and sees only assigned tournaments; organizer opens
   the Arbiters list, edits an Arbiter email, assigns/revokes access, uses Remove Arbiter on a
   test seat. Confirm owners/admins still see their full menu.

## 6. Post-migration verification SQL (read-only, not executed)

V1 — objects:
```sql
select
  to_regclass('public.academy_arbiter_records')                                     as records_table,
  to_regprocedure('public.academy_my_arbiter_records()')                             as my_records_fn,
  to_regprocedure('public.academy_edit_arbiter_record(uuid,uuid,text,text)')         as edit_fn,
  to_regprocedure('public.academy_retire_arbiter_record(uuid,uuid)')                 as retire_fn,
  to_regprocedure('public.academy_invite_orbiter(uuid,text,text,jsonb)')              as invite_fn,
  to_regprocedure('public.academy_invite_orbiter_legacy_identity(uuid,text,text,jsonb)') as legacy_invite_fn,
  to_regprocedure('public.bootstrap_default_org(text)')                              as bootstrap_fn,
  to_regprocedure('public.bootstrap_default_org_legacy_identity(text)')              as legacy_bootstrap_fn;
```
All non-null.

V2 — counts (compare to P5):
```sql
select
  (select count(*) from public.academy_arbiter_records)                      as records,        -- = orbiter_seats
  (select count(*) from public.organization_members where role = 'orbiter')  as orbiter_seats,  -- = 0
  (select count(*) from public.organization_members where role <> 'orbiter') as staff_rows,     -- = staff_rows
  (select count(*) from public.orbiter_tournament_access)                    as access_rows,    -- = access_rows
  (select count(*) from public.orbiter_tournament_access where revoked_at is not null) as revoked_rows,
  (select count(*) from public.orbiter_tournament_access where expires_at is not null) as expiring_rows,
  (select count(*) from public.orbiter_permissions)                          as permission_rows,
  (select count(*) from public.academy_audit_log)                            as audit_rows;     -- >= baseline
```

V3 — backfill identity (both must be 0):
```sql
select count(*) filter (where id is distinct from auth_user_id) as relinked,
       count(*) filter (where retired_at is not null)           as retired
from public.academy_arbiter_records;
```

V4 — every seat from the P5 export exists as a record with the same ID (run with the exported
list, or spot-check):
```sql
select r.organization_id, r.id, r.status, r.must_change_password, r.created_at
from public.academy_arbiter_records r order by 1, 2;
```

V5 — new foreign keys present, old ones gone:
```sql
select conrelid::regclass as table_name, conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conname in ('orbiter_access_record_fkey','arbiter_contacts_record_fkey','arbiter_attempts_record_fkey',
  'orbiter_tournament_access_user_id_fkey','academy_orbiter_contacts_user_id_fkey',
  'academy_orbiter_email_attempts_user_id_fkey')
order by 2;
```
Exactly the three `*_record_fkey` rows.

V6 — every Arbiter with an Auth email has a contact (must return 0 rows):
```sql
select r.organization_id, r.id
from public.academy_arbiter_records r
join auth.users u on u.id = r.auth_user_id
where u.email is not null
  and not exists (select 1 from public.academy_orbiter_contacts c
    where c.organization_id = r.organization_id and c.user_id = r.id);
```

V7 — policies and privileges:
```sql
select tablename, policyname, qual
from pg_policies
where schemaname = 'public'
  and policyname in ('orbiter_access_select','orbiter_permissions_select','arbiter_records_read');

select has_table_privilege('authenticated','public.orbiter_tournament_access','DELETE') as access_delete, -- false
       has_table_privilege('authenticated','public.orbiter_permissions','DELETE')       as perms_delete;  -- false
```

## 7. Rollback and its limitation

Run `db/rollbacks/20261107000000_arbiter_record_identity_down.sql` in one run (own transaction).
It moves records back into `organization_members`, restores the three `auth.users` foreign keys,
the original policies, the delete privilege and the pre-#3 function bodies (with
`check_function_bodies = off`), and drops the new table and functions. Tested only on PGlite.

Limitation: the old model allows one row per account per academy in `organization_members`.
After #3 an organizer can link an Arbiter record to an account that is already the owner, an admin
or a member of the same academy. The old model cannot store that account as both staff and Arbiter.
In that case the rollback stops with "Rollback blocked: an Arbiter record is linked to an account
that is already staff in the same academy" and changes nothing. The same happens if one account is
linked to two records in one academy, two records would merge onto one tournament grant, or the
access history belongs to an Auth account that no longer exists. To roll back, an operator must first
resolve each such record manually (for example retire it or re-link it). The longer #3 is live, the
more likely this becomes. Records re-linked to an account in a different academy are moved onto that
account automatically.

Retired records (permanent delete) are not restored as memberships. Their access history stays under
the original account ID.
