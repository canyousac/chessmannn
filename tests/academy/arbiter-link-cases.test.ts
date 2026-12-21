import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// No external database, Auth API or email calls. Apply the entire candidate to a disposable database.
const org = "11111111-1111-4111-8111-111111111111";
const other = "11111111-1111-4111-8111-999999999999";
const original = "22222222-2222-4222-8222-222222222222";
const owner = "33333333-3333-4333-8333-333333333333";
const elsewhere = "44444444-4444-4444-8444-444444444444";
const t1 = "aaaaaaaa-0000-4000-8000-000000000001";
const t2 = "aaaaaaaa-0000-4000-8000-000000000002";
const grant = "bbbbbbbb-0000-4000-8000-000000000001";
const second = "55555555-5555-4555-8555-555555555555";
const member = "66666666-6666-4666-8666-666666666666";
const third = "77777777-7777-4777-8777-777777777777";
let db: PGlite;
async function rows(sql: string) {
  return (await db.query(sql)).rows;
}
async function edit(record: string, email: string, inOrg = org) {
  return (
    await db.query<{ result: Record<string, unknown> }>(
      "select academy_edit_arbiter_record($1,$2,$3,'Arbiter') result",
      [inOrg, record, email],
    )
  ).rows[0]?.result;
}
async function link(record: string, email: string) {
  return (
    await db.query<{ result: Record<string, unknown> }>(
      "select academy_link_orbiter_existing_account($1,$2,$3) result",
      [org, record, email],
    )
  ).rows[0]?.result;
}
async function addRecord(id: string, email: string, inOrg = org) {
  await db.exec(`insert into auth.users(id,email) values('${id}','${email}') on conflict do nothing;
    insert into academy_arbiter_records(organization_id,id,auth_user_id) values('${inOrg}','${id}','${id}');
    insert into academy_orbiter_contacts(organization_id,user_id,email) values('${inOrg}','${id}','${email}');`);
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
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
      user_id uuid references auth.users(id),tournament_id uuid,event_id uuid,status text default 'active',expires_at timestamptz,
      revoked_at timestamptz,granted_by uuid,unique(tournament_id,user_id));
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
          values($1,$2,$3,$4,$5) returning id into _id;
        insert into orbiter_permissions select _id,p from unnest($6) p;
        return _id; end $$;
    create function academy_invite_orbiter(uuid,text,text,jsonb) returns jsonb language sql as 'select ''{}''::jsonb';
    create function bootstrap_default_org(text default null) returns table(organization_id uuid,name text,kind org_kind,role org_role)
      language sql as 'select o.id,o.name,o.kind,m.role from organizations o join organization_members m on m.organization_id=o.id where m.user_id=auth.uid()';
    insert into organizations(id) values('${org}'),('${other}');
    insert into auth.users(id,email,encrypted_password) values('${original}','typo@example.com','pw-original'),
      ('${owner}','owner@example.com','pw-owner'),('${elsewhere}','coach@example.com','pw-coach');
    insert into organization_members(organization_id,user_id,role) values('${org}','${original}','orbiter'),
      ('${org}','${owner}','owner'),('${other}','${elsewhere}','owner');
    insert into tournaments values('${t1}','${org}',null),('${t2}','${org}',null);
    insert into orbiter_tournament_access(id,organization_id,user_id,tournament_id,status,expires_at)
      values('${grant}','${org}','${original}','${t1}','active','2099-01-01');
    insert into orbiter_permissions values('${grant}','results');
    insert into academy_audit_log(action,target_user_id,metadata) values('historical','${original}','{"retained":true}');
  `);
  await db.exec(
    readFileSync("db/migrations/20261105000000_orbiter_contact_notifications.sql", "utf8"),
  );
  await db.exec(
    readFileSync("db/migrations/20261106000000_orbiter_link_existing_account.sql", "utf8"),
  );
  await db.exec(readFileSync("db/migrations/20261107000000_arbiter_record_identity.sql", "utf8"));
  await db.exec(
    readFileSync("db/migrations/20261108000000_arbiter_link_case_separation.sql", "utf8"),
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});

// Database integration tests: real migrations on disposable PGlite; Auth/email are table fixtures only.
describe("Arbiter account-linking cases (20261108)", () => {
  it("1. owner of another academy links as Arbiter here; their own academy is untouched", async () => {
    expect(await edit(original, "coach@example.com")).toMatchObject({
      recordId: original,
      associated: true,
    });
    expect(
      await rows(
        `select organization_id,role::text from organization_members where user_id='${elsewhere}'`,
      ),
    ).toEqual([{ organization_id: other, role: "owner" }]);
  });
  it("2. an Arbiter elsewhere gets an independent record here", async () => {
    await addRecord(second, "second@example.com", other);
    await addRecord(member, "member@example.com");
    await db.exec(`update academy_arbiter_records set auth_user_id=null where id='${member}'`);
    await db.exec(`update auth.users set email='helper@example.com' where id='${member}'`);
    expect(await edit(member, "second@example.com")).toMatchObject({
      recordId: member,
      associated: true,
    });
    expect(
      await rows(
        `select organization_id from academy_arbiter_records where auth_user_id='${second}' order by 1`,
      ),
    ).toEqual(
      [{ organization_id: org }, { organization_id: other }].sort((a, b) =>
        a.organization_id.localeCompare(b.organization_id),
      ),
    );
  });
  it("3. an account that already has a record here is reported, not duplicated", async () => {
    const before = await rows("select * from academy_arbiter_records order by id");
    await expect(edit(original, "second@example.com")).rejects.toMatchObject({
      hint: "existing_record",
      detail: member,
    });
    expect(await link(original, "second@example.com")).toMatchObject({
      state: "existing_record",
      recordId: member,
    });
    expect(await rows("select * from academy_arbiter_records order by id")).toEqual(before);
  });
  it("4. a staff account here keeps its role and gets an explicit staffRole result", async () => {
    expect(await link(original, "owner@example.com")).toMatchObject({
      state: "linked",
      staffRole: "owner",
    });
    expect(
      await rows(
        `select role::text,status::text from organization_members where user_id='${owner}' and organization_id='${org}'`,
      ),
    ).toEqual([{ role: "owner", status: "active" }]);
  });
  it("5. correcting the email updates the same record; a real duplicate contact still conflicts", async () => {
    await db.exec(`insert into auth.users(id,email) values('${third}','third-login@example.com');
      insert into academy_arbiter_records(organization_id,id,auth_user_id) values('${org}','${third}',null);
      insert into academy_orbiter_contacts(organization_id,user_id,email) values('${org}','${third}','nobody@example.com');`);
    expect(await edit(original, "corrected@example.com")).toMatchObject({
      recordId: original,
      emailChanged: true,
    });
    expect(
      await rows(
        `select email from academy_orbiter_contacts where user_id='${original}' and organization_id='${org}'`,
      ),
    ).toEqual([{ email: "corrected@example.com" }]);
    await expect(edit(original, "nobody@example.com")).rejects.toMatchObject({
      hint: "contact_conflict",
    });
  });
  it("6. concurrent links keep one record per account", async () => {
    await Promise.allSettled([
      link(original, "owner@example.com"),
      link(original, "owner@example.com"),
    ]);
    expect(
      await rows(
        `select count(*)::int n from academy_arbiter_records where organization_id='${org}' and auth_user_id='${owner}'`,
      ),
    ).toEqual([{ n: 1 }]);
  });
  it("7. retiring keeps the Auth account and other academies, and frees the email for reuse", async () => {
    await db.query("select academy_retire_arbiter_record($1,$2)", [org, third]);
    expect(await rows(`select email from auth.users where id='${second}'`)).toEqual([
      { email: "second@example.com" },
    ]);
    expect(
      await rows(
        `select status::text,retired_at is null live from academy_arbiter_records where organization_id='${other}' and id='${second}'`,
      ),
    ).toEqual([{ status: "active", live: true }]);
    expect(await edit(original, "nobody@example.com")).toMatchObject({ recordId: original });
    expect(
      await rows(
        `select count(*)::int n from academy_orbiter_contacts where user_id='${third}' and organization_id='${org}'`,
      ),
    ).toEqual([{ n: 1 }]);
  });
  it("8. linking preserves the record ID, assignment ID, expiry and permissions", async () => {
    expect(
      await rows(
        `select id,user_id,expires_at::text from orbiter_tournament_access where id='${grant}'`,
      ),
    ).toEqual([{ id: grant, user_id: original, expires_at: "2099-01-01 00:00:00+00" }]);
    expect(
      await rows(`select permission::text from orbiter_permissions where access_id='${grant}'`),
    ).toEqual([{ permission: "results" }]);
  });
});
