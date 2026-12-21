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
let db: PGlite;
async function rows(sql: string) {
  return (await db.query(sql)).rows;
}
async function edit(email: string) {
  return (
    await db.query<{ result: Record<string, unknown> }>(
      "select academy_edit_arbiter_record($1,$2,$3,'Arbiter') result",
      [org, original, email],
    )
  ).rows[0]?.result;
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
}, 30000);
afterAll(async () => {
  await db?.close();
});
describe("persistent Arbiter record association", () => {
  it("backfills original IDs and preserves assignment IDs, expiry and history", async () => {
    expect(await rows(`select id,auth_user_id from academy_arbiter_records`)).toEqual([
      { id: original, auth_user_id: original },
    ]);
    expect(await rows(`select id,user_id,expires_at::text from orbiter_tournament_access`)).toEqual(
      [{ id: grant, user_id: original, expires_at: "2099-01-01 00:00:00+00" }],
    );
    expect(await rows(`select metadata from academy_audit_log where action='historical'`)).toEqual([
      { metadata: { retained: true } },
    ]);
  });
  it("editing to existing owner does not grow records or change Auth/ownership", async () => {
    expect(await edit("owner@example.com")).toMatchObject({ recordId: original, associated: true });
    expect(await rows(`select id,auth_user_id from academy_arbiter_records`)).toEqual([
      { id: original, auth_user_id: owner },
    ]);
    expect(
      await rows(`select role::text from organization_members where user_id='${owner}'`),
    ).toEqual([{ role: "owner" }]);
    expect(
      await rows(`select email,encrypted_password from auth.users where id='${owner}'`),
    ).toEqual([{ email: "owner@example.com", encrypted_password: "pw-owner" }]);
    expect(
      await rows(`select permission::text from orbiter_permissions where access_id='${grant}'`),
    ).toEqual([{ permission: "results" }]);
  });
  it("repeated and overlapping Saves keep one record and grant", async () => {
    await Promise.all([edit("owner@example.com"), edit("owner@example.com")]);
    expect(await rows("select count(*)::int n from academy_arbiter_records")).toEqual([{ n: 1 }]);
    expect(await rows("select count(*)::int n from orbiter_tournament_access")).toEqual([{ n: 1 }]);
  });
  it("new-email correction updates original record without creating an account", async () => {
    await edit("fresh@example.com");
    expect(await rows("select id,auth_user_id from academy_arbiter_records")).toEqual([
      { id: original, auth_user_id: owner },
    ]);
    expect(
      await rows(`select email from academy_orbiter_contacts where user_id='${original}'`),
    ).toEqual([{ email: "fresh@example.com" }]);
    expect(await rows("select count(*)::int n from auth.users")).toEqual([{ n: 3 }]);
  });
  it("different academy user gains only the original record's scoped grants", async () => {
    await edit("coach@example.com");
    expect(
      await rows(
        `select organization_id,role::text from organization_members where user_id='${elsewhere}'`,
      ),
    ).toEqual([{ organization_id: other, role: "owner" }]);
    await db.exec(`update test_actor set id='${elsewhere}',allowed=false`);
    expect(
      await rows(
        `select orbiter_has_permission('${t1}','results') allowed, is_org_member('${org}','member') staff`,
      ),
    ).toEqual([{ allowed: true, staff: false }]);
    await db.exec(`update test_actor set id='${original}'`);
    expect(await rows(`select orbiter_has_permission('${t1}','results') allowed`)).toEqual([
      { allowed: false },
    ]);
    await db.exec(`update test_actor set id='${owner}',allowed=true`);
  });
  it("pending invitations reject atomically", async () => {
    await db.exec(
      `insert into academy_orbiter_invites(organization_id,email,status) values('${org}','pending@example.com','pending')`,
    );
    const before = await rows("select * from academy_arbiter_records");
    await expect(edit("pending@example.com")).rejects.toMatchObject({ hint: "pending_invite" });
    expect(await rows("select * from academy_arbiter_records")).toEqual(before);
  });
  it("ambiguous emails reject without changing contact or association", async () => {
    await db.exec(
      `insert into auth.users(id,email) values(gen_random_uuid(),'duplicate@example.com'),(gen_random_uuid(),'DUPLICATE@example.com')`,
    );
    const before = await rows("select * from academy_orbiter_contacts");
    await expect(edit("duplicate@example.com")).rejects.toMatchObject({
      hint: "ambiguous_identity",
    });
    expect(await rows("select * from academy_orbiter_contacts")).toEqual(before);
  });
  it("existing arbiter receives another assignment idempotently without changing old expiry", async () => {
    const args = [
      org,
      elsewhere,
      "coach@example.com",
      null,
      JSON.stringify([{ tournament_id: t2, permissions: ["players"], expires_at: null }]),
      false,
    ];
    await Promise.all([
      db.query("select academy_provision_orbiter($1,$2,$3,$4,$5,$6)", args),
      db.query("select academy_provision_orbiter($1,$2,$3,$4,$5,$6)", args),
    ]);
    expect(
      await rows(
        `select count(*)::int n from orbiter_tournament_access where user_id='${original}'`,
      ),
    ).toEqual([{ n: 2 }]);
    expect(
      await rows(`select expires_at::text from orbiter_tournament_access where id='${grant}'`),
    ).toEqual([{ expires_at: "2099-01-01 00:00:00+00" }]);
  });
  it("unauthorized callers cannot associate or remove", async () => {
    await db.exec(`update test_actor set allowed=false`);
    await expect(edit("owner@example.com")).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.query("select academy_retire_arbiter_record($1,$2)", [org, original]),
    ).rejects.toMatchObject({ code: "42501" });
    await db.exec(`update test_actor set allowed=true`);
  });
  it("Remove preserves global account, unrelated roles, expiry, permissions and revocation history", async () => {
    await db.query("select academy_set_orbiter_membership($1,$2,'remove')", [org, original]);
    const before = await rows(
      `select revoked_at::text from orbiter_tournament_access where id='${grant}'`,
    );
    await db.query("select academy_set_orbiter_membership($1,$2,'remove')", [org, original]);
    expect(
      await rows(`select revoked_at::text from orbiter_tournament_access where id='${grant}'`),
    ).toEqual(before);
    expect(await rows(`select count(*)::int n from auth.users where id='${elsewhere}'`)).toEqual([
      { n: 1 },
    ]);
    expect(
      await rows(`select role::text from organization_members where user_id='${elsewhere}'`),
    ).toEqual([{ role: "owner" }]);
    expect(
      await rows(`select permission::text from orbiter_permissions where access_id='${grant}'`),
    ).toEqual([{ permission: "results" }]);
  });
  it("permanent removal retires only the record, retaining audit and grants", async () => {
    await db.query("select academy_retire_arbiter_record($1,$2)", [org, original]);
    expect(
      await rows(`select auth_user_id,retired_at is not null retired from academy_arbiter_records`),
    ).toEqual([{ auth_user_id: null, retired: true }]);
    expect(await rows(`select count(*)::int n from auth.users`)).toEqual([{ n: 5 }]);
    expect(await rows(`select count(*)::int n from orbiter_tournament_access`)).toEqual([{ n: 2 }]);
    expect(
      await rows(
        `select metadata->>'academy_only' scoped from academy_audit_log where action='orbiter_deleted'`,
      ),
    ).toEqual([{ scoped: "true" }]);
    await expect(
      db.query("select academy_prepare_orbiter_deletion($1,$2)", [org, original]),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
