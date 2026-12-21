import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Staging validation for 20261107000000_arbiter_record_identity.sql and its
 * rollback. Every case runs on its own disposable in-memory database; no
 * external database, Auth API or email delivery is ever contacted.
 */
const A = "11111111-1111-4111-8111-111111111111"; // academy under test
const B = "11111111-1111-4111-8111-999999999999"; // unrelated academy
const arb = "22222222-2222-4222-8222-222222222222"; // legacy Arbiter (A)
const arb2 = "22222222-2222-4222-8222-333333333333"; // second legacy Arbiter (A)
const owner = "33333333-3333-4333-8333-333333333333";
const admin = "55555555-5555-4555-8555-555555555555";
const member = "66666666-6666-4666-8666-666666666666";
const ownerB = "44444444-4444-4444-8444-444444444444"; // owns B, Arbiter nowhere
const t1 = "aaaaaaaa-0000-4000-8000-000000000001";
const t2 = "aaaaaaaa-0000-4000-8000-000000000002";
const g1 = "bbbbbbbb-0000-4000-8000-000000000001";
const g2 = "bbbbbbbb-0000-4000-8000-000000000002";
const g3 = "bbbbbbbb-0000-4000-8000-000000000003";
const mail = "cccccccc-0000-4000-8000-000000000001";

const read = (f: string) => readFileSync(f, "utf8");
const MIGRATION = "db/migrations/20261107000000_arbiter_record_identity.sql";
const ROLLBACK = "db/rollbacks/20261107000000_arbiter_record_identity_down.sql";

const BASE = `
  create role authenticated; create role service_role; create role anon;
  create schema auth;
  create table auth.users(id uuid primary key,email text,encrypted_password text,email_confirmed_at timestamptz default now());
  create table test_actor(id uuid,allowed boolean); insert into test_actor values('${owner}',true);
  create function auth.uid() returns uuid language sql as 'select id from test_actor';
  create type org_role as enum('owner','admin','member','orbiter');
  create type org_kind as enum('club','academy');
  create type member_status as enum('active','suspended');
  create type orbiter_permission as enum('overview','players','checkin','rounds','standings','playoff','results');
  create table organizations(id uuid primary key,name text default 'Academy',kind org_kind default 'academy');
  create table organization_members(organization_id uuid,user_id uuid references auth.users(id),role org_role,
    status member_status default 'active',must_change_password boolean default false,
    created_at timestamptz default now(),updated_at timestamptz default now(),primary key(organization_id,user_id));
  create table tournaments(id uuid primary key,organization_id uuid,event_id uuid);
  create table academy_orbiter_invites(id uuid primary key default gen_random_uuid(),organization_id uuid,email text,status text,
    display_name text,invited_by uuid,accepted_user_id uuid,accepted_at timestamptz);
  create table academy_orbiter_invite_assignments(invite_id uuid,tournament_id uuid,event_id uuid,status text,expires_at timestamptz,permissions orbiter_permission[]);
  create table orbiter_tournament_access(id uuid primary key default gen_random_uuid(),organization_id uuid,
    user_id uuid,tournament_id uuid,event_id uuid,status text default 'active',expires_at timestamptz,
    revoked_at timestamptz,granted_by uuid,unique(tournament_id,user_id),
    constraint orbiter_tournament_access_user_id_fkey foreign key(user_id) references auth.users(id) on delete cascade);
  create table orbiter_permissions(access_id uuid,permission orbiter_permission,unique(access_id,permission));
  create table academy_audit_log(id uuid default gen_random_uuid(),organization_id uuid,actor_user_id uuid,actor_role org_role,
    action text,target_user_id uuid,target_tournament_id uuid,target_type text,target_id uuid,metadata jsonb);
  create function has_role(uuid,text) returns boolean language sql as 'select false';
  create function is_org_member(uuid,org_role default 'member') returns boolean language sql as 'select allowed from test_actor';
  create function assert_academy_admin(uuid) returns void language plpgsql as $$ begin
    if not (select allowed from test_actor) then raise exception 'Forbidden' using errcode='42501'; end if; end $$;
  create function academy_record_audit_event(uuid,text,uuid,uuid,text,uuid,jsonb) returns uuid language sql as
    'insert into academy_audit_log(organization_id,actor_user_id,actor_role,action,target_user_id,target_tournament_id,target_type,target_id,metadata)
      values($1,auth.uid(),''owner'',$2,$3,$4,$5,$6,$7) returning id';
  create function orbiter_access_is_live(text,timestamptz) returns boolean language sql as 'select $1=''active'' and ($2 is null or $2>now())';
  create function assert_tournaments_in_academy(uuid,uuid[]) returns void language plpgsql as $$ begin
    if exists(select 1 from unnest($2) t where not exists(select 1 from tournaments where id=t and organization_id=$1)) then
      raise exception 'Wrong academy'; end if; end $$;
  create function assert_events_in_academy(uuid,uuid[]) returns void language plpgsql as $$ begin
    if cardinality($2)>0 then raise exception 'No events in this fixture'; end if; end $$;
  create function apply_orbiter_target_assignment(uuid,uuid,uuid,uuid,timestamptz,orbiter_permission[]) returns uuid
    language plpgsql as $$ declare _id uuid; begin
      insert into orbiter_tournament_access(organization_id,user_id,tournament_id,event_id,expires_at)
        values($1,$2,$3,$4,$5)
        on conflict(tournament_id,user_id) do update set status='active',revoked_at=null,expires_at=excluded.expires_at
        returning id into _id;
      insert into orbiter_permissions select _id,p from unnest($6) p on conflict do nothing;
      return _id; end $$;
  create function academy_invite_orbiter(uuid,text,text,jsonb) returns jsonb language sql as 'select ''{"legacy":true}''::jsonb';
  create function bootstrap_default_org(text default null) returns table(organization_id uuid,name text,kind org_kind,role org_role)
    language sql as 'select o.id,o.name,o.kind,m.role from organizations o join organization_members m on m.organization_id=o.id where m.user_id=auth.uid()';
  grant execute on function academy_invite_orbiter(uuid,text,text,jsonb) to authenticated;

  insert into organizations(id) values('${A}'),('${B}');
  insert into auth.users(id,email,encrypted_password) values
    ('${arb}','arbiter@example.com','pw-arb'),('${arb2}','second@example.com','pw-arb2'),
    ('${owner}','owner@example.com','pw-owner'),('${admin}','admin@example.com','pw-admin'),
    ('${member}','member@example.com','pw-member'),('${ownerB}','coach@example.com','pw-coach');
  insert into organization_members(organization_id,user_id,role,created_at) values
    ('${A}','${owner}','owner','2026-01-01'),('${A}','${admin}','admin','2026-01-02'),
    ('${A}','${member}','member','2026-01-03'),('${A}','${arb}','orbiter','2026-02-01'),
    ('${A}','${arb2}','orbiter','2026-02-02'),('${B}','${ownerB}','owner','2026-01-05');
  insert into tournaments values('${t1}','${A}',null),('${t2}','${A}',null);
  insert into orbiter_tournament_access(id,organization_id,user_id,tournament_id,status,expires_at,revoked_at) values
    ('${g1}','${A}','${arb}','${t1}','active','2099-01-01',null),
    ('${g2}','${A}','${arb}','${t2}','revoked',null,'2026-03-01'),
    ('${g3}','${A}','${arb2}','${t1}','active',null,null);
  insert into orbiter_permissions values('${g1}','results'),('${g1}','rounds'),('${g2}','players'),('${g3}','checkin');
  insert into academy_audit_log(organization_id,action,target_user_id,metadata)
    values('${A}','historical','${arb}','{"retained":true}');
`;

const SNAPSHOT_QUERIES = {
  users: "select id,email,encrypted_password from auth.users order by id",
  staff:
    "select organization_id,user_id,role::text from organization_members where role<>'orbiter' order by 1,2",
  grants:
    "select id,user_id,tournament_id,status,expires_at::text,revoked_at::text from orbiter_tournament_access order by id",
  perms: "select access_id,permission::text from orbiter_permissions order by 1,2",
  audit: "select action,target_user_id,metadata from academy_audit_log where action='historical'",
  contacts:
    "select organization_id,user_id,email,revision from academy_orbiter_contacts order by 2",
  attempts: "select id,user_id,recipient,status from academy_orbiter_email_attempts order by id",
};

async function rows(db: PGlite, sql: string, params: unknown[] = []) {
  return (await db.query(sql, params)).rows;
}
async function snapshot(db: PGlite) {
  const out: Record<string, unknown[]> = {};
  for (const [k, q] of Object.entries(SNAPSHOT_QUERIES)) out[k] = await rows(db, q);
  return out;
}
/** Legacy schema + the two prerequisite migrations + contact/email history. */
async function legacyDb(extra = "") {
  const db = new PGlite();
  await db.exec(BASE + extra);
  await db.exec(read("db/migrations/20261105000000_orbiter_contact_notifications.sql"));
  await db.exec(read("db/migrations/20261106000000_orbiter_link_existing_account.sql"));
  await db.exec(`
    insert into academy_orbiter_contacts(organization_id,user_id,email,display_name,revision)
      values('${A}','${arb}','arbiter@example.com','Arbiter',3);
    insert into academy_orbiter_email_attempts(id,organization_id,user_id,recipient,revision,fingerprint,status)
      values('${mail}','${A}','${arb}','arbiter@example.com',3,'fp','accepted');
  `);
  return db;
}
async function migratedDb() {
  const db = await legacyDb();
  await db.exec(read(MIGRATION));
  return db;
}
const edit = (db: PGlite, record: string, email: string) =>
  rows(db, "select academy_edit_arbiter_record($1,$2,$3,'Arbiter') r", [A, record, email]);

describe("migration on realistic legacy data", () => {
  it("preserves IDs, accounts, staff, grants, expiry, revocations, audit, contacts and email history", async () => {
    const db = await legacyDb();
    const before = await snapshot(db);
    await db.exec(read(MIGRATION));
    const after = await snapshot(db);
    expect(after.users).toEqual(before.users);
    expect(after.staff).toEqual(before.staff);
    expect(after.grants).toEqual(before.grants);
    expect(after.perms).toEqual(before.perms);
    expect(after.audit).toEqual(before.audit);
    expect(after.attempts).toEqual(before.attempts);
    // Existing contact kept as-is; the second Arbiter gains a contact from their Auth email.
    expect(after.contacts).toEqual([
      { organization_id: A, user_id: arb, email: "arbiter@example.com", revision: 3 },
      { organization_id: A, user_id: arb2, email: "second@example.com", revision: 1 },
    ]);
    expect(
      await rows(db, "select id,auth_user_id from academy_arbiter_records order by id"),
    ).toEqual([
      { id: arb, auth_user_id: arb },
      { id: arb2, auth_user_id: arb2 },
    ]);
    expect(
      await rows(db, "select count(*)::int n from organization_members where role='orbiter'"),
    ).toEqual([{ n: 0 }]);
    await db.close();
  }, 30000);

  it("rolls back completely when an access row has no Arbiter seat", async () => {
    const orphan = "77777777-7777-4777-8777-777777777777";
    const db = await legacyDb(`
      insert into auth.users(id,email) values('${orphan}','orphan@example.com');
      insert into orbiter_tournament_access(organization_id,user_id,tournament_id) values('${A}','${orphan}','${t2}');
    `);
    const before = await snapshot(db);
    await expect(db.exec(read(MIGRATION))).rejects.toThrow(/Orphaned Arbiter access/);
    await db.exec("rollback").catch(() => undefined);
    expect(await snapshot(db)).toEqual(before);
    expect(await rows(db, "select to_regclass('public.academy_arbiter_records') t")).toEqual([
      { t: null },
    ]);
    expect(
      await rows(db, "select count(*)::int n from organization_members where role='orbiter'"),
    ).toEqual([{ n: 2 }]);
    await db.close();
  }, 30000);

  it("enforces record foreign keys and one record per account per academy", async () => {
    const db = await migratedDb();
    await expect(
      db.exec(
        `insert into orbiter_tournament_access(organization_id,user_id,tournament_id) values('${A}','${owner}','${t2}')`,
      ),
    ).rejects.toThrow(/foreign key/);
    await expect(
      db.exec(
        `insert into academy_arbiter_records(organization_id,auth_user_id) values('${A}','${arb}')`,
      ),
    ).rejects.toThrow(/duplicate key/);
    await expect(db.exec(`delete from academy_arbiter_records where id='${arb}'`)).rejects.toThrow(
      /foreign key/,
    );
    await db.close();
  }, 30000);
});

describe("application operations after migration", () => {
  it("new email updates the same record and creates no account", async () => {
    const db = await migratedDb();
    await edit(db, arb, "new@example.com");
    expect(
      await rows(db, `select id,auth_user_id from academy_arbiter_records where id='${arb}'`),
    ).toEqual([{ id: arb, auth_user_id: arb }]);
    expect(
      await rows(db, `select email from academy_orbiter_contacts where user_id='${arb}'`),
    ).toEqual([{ email: "new@example.com" }]);
    expect(await rows(db, "select count(*)::int n from auth.users")).toEqual([{ n: 6 }]);
    await db.close();
  }, 30000);

  it("owner email links the record without changing ownership or Auth", async () => {
    const db = await migratedDb();
    await edit(db, arb, "owner@example.com");
    expect(
      await rows(db, `select auth_user_id from academy_arbiter_records where id='${arb}'`),
    ).toEqual([{ auth_user_id: owner }]);
    expect(
      await rows(db, `select role::text from organization_members where user_id='${owner}'`),
    ).toEqual([{ role: "owner" }]);
    expect(await rows(db, `select encrypted_password from auth.users where id='${owner}'`)).toEqual(
      [{ encrypted_password: "pw-owner" }],
    );
    await db.close();
  }, 30000);

  it("another academy's owner gains only this record's grants", async () => {
    const db = await migratedDb();
    await edit(db, arb, "coach@example.com");
    await db.exec(`update test_actor set id='${ownerB}',allowed=false`);
    expect(
      await rows(
        db,
        `select orbiter_has_permission('${t1}','results') r, orbiter_has_permission('${t2}','players') revoked`,
      ),
    ).toEqual([{ r: true, revoked: false }]);
    expect(
      await rows(
        db,
        `select organization_id,role::text from organization_members where user_id='${ownerB}'`,
      ),
    ).toEqual([{ organization_id: B, role: "owner" }]);
    await db.close();
  }, 30000);

  it("rejects an email already used by another Arbiter record in the academy", async () => {
    const db = await migratedDb();
    await expect(edit(db, arb, "second@example.com")).rejects.toThrow();
    expect(
      await rows(db, `select auth_user_id from academy_arbiter_records where id='${arb}'`),
    ).toEqual([{ auth_user_id: arb }]);
    await db.close();
  }, 30000);

  it("concurrent edits keep one record and one grant per tournament", async () => {
    const db = await migratedDb();
    await Promise.all([edit(db, arb, "owner@example.com"), edit(db, arb, "owner@example.com")]);
    expect(await rows(db, "select count(*)::int n from academy_arbiter_records")).toEqual([
      { n: 2 },
    ]);
    expect(
      await rows(
        db,
        `select count(*)::int n from orbiter_tournament_access where user_id='${arb}'`,
      ),
    ).toEqual([{ n: 2 }]);
    await db.close();
  }, 30000);

  it("remove and retire keep the global account and the other academy intact", async () => {
    const db = await migratedDb();
    await edit(db, arb, "coach@example.com");
    await rows(db, "select academy_set_orbiter_membership($1,$2,'remove')", [A, arb]);
    expect(await rows(db, `select status from orbiter_tournament_access where id='${g1}'`)).toEqual(
      [{ status: "revoked" }],
    );
    await rows(db, "select academy_retire_arbiter_record($1,$2)", [A, arb]);
    expect(
      await rows(db, `select email,encrypted_password from auth.users where id='${ownerB}'`),
    ).toEqual([{ email: "coach@example.com", encrypted_password: "pw-coach" }]);
    expect(
      await rows(db, `select role::text from organization_members where user_id='${ownerB}'`),
    ).toEqual([{ role: "owner" }]);
    expect(
      await rows(db, `select count(*)::int n from orbiter_permissions where access_id='${g1}'`),
    ).toEqual([{ n: 2 }]);
    await db.close();
  }, 30000);
});

describe("documented rollback on a disposable copy", () => {
  it("restores legacy memberships, foreign keys, policies and all data", async () => {
    const db = await legacyDb();
    const before = await snapshot(db);
    await db.exec(read(MIGRATION));
    await db.exec(read(ROLLBACK));
    const after = await snapshot(db);
    expect(after.grants).toEqual(before.grants);
    expect(after.perms).toEqual(before.perms);
    expect(after.staff).toEqual(before.staff);
    expect(after.users).toEqual(before.users);
    expect(after.attempts).toEqual(before.attempts);
    expect(
      await rows(db, "select user_id from organization_members where role='orbiter' order by 1"),
    ).toEqual([{ user_id: arb }, { user_id: arb2 }]);
    expect(await rows(db, "select to_regclass('public.academy_arbiter_records') t")).toEqual([
      { t: null },
    ]);
    expect(
      await rows(
        db,
        `select conname from pg_constraint where conname in ('orbiter_tournament_access_user_id_fkey',
          'academy_orbiter_contacts_user_id_fkey','academy_orbiter_email_attempts_user_id_fkey') order by 1`,
      ),
    ).toHaveLength(3);
    expect(
      await rows(db, "select academy_invite_orbiter($1,'x@example.com',null,'[]') r", [A]),
    ).toEqual([{ r: { legacy: true } }]);
    expect(await rows(db, "select to_regproc('public.academy_edit_arbiter_record') p")).toEqual([
      { p: null },
    ]);
    // Legacy authorization reads the membership row again.
    await db.exec(`update test_actor set id='${arb}',allowed=false`);
    expect(await rows(db, `select orbiter_has_permission('${t1}','results') r`)).toEqual([
      { r: true },
    ]);
    await db.close();
  }, 30000);

  it("moves a record re-linked to another academy's account onto that account", async () => {
    const db = await migratedDb();
    await edit(db, arb, "coach@example.com");
    await db.exec(read(ROLLBACK));
    expect(
      await rows(db, `select user_id from orbiter_tournament_access where id='${g1}'`),
    ).toEqual([{ user_id: ownerB }]);
    expect(
      await rows(
        db,
        `select organization_id,role::text from organization_members where user_id='${ownerB}' order by 1`,
      ),
    ).toEqual([
      { organization_id: A, role: "orbiter" },
      { organization_id: B, role: "owner" },
    ]);
    await db.close();
  }, 30000);

  it("refuses to roll back, changing nothing, when a record links to same-academy staff", async () => {
    const db = await migratedDb();
    await edit(db, arb, "owner@example.com");
    const before = await snapshot(db);
    await expect(db.exec(read(ROLLBACK))).rejects.toThrow(/Rollback blocked/);
    await db.exec("rollback").catch(() => undefined);
    expect(await snapshot(db)).toEqual(before);
    expect(await rows(db, "select to_regclass('public.academy_arbiter_records') t")).toEqual([
      { t: "academy_arbiter_records" },
    ]);
    await db.close();
  }, 30000);
});
