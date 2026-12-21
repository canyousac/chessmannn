import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orbiterDetailsSchema } from "@/services/academy/orbiter-details";

const org = "11111111-1111-4111-8111-111111111111";
const user = "22222222-2222-4222-8222-222222222222";
const other = "33333333-3333-4333-8333-333333333333";
let db: PGlite;
const update = (email: string) =>
  db.query("select academy_update_orbiter_details($1,$2,$3,$4) as result", [
    org,
    user,
    email,
    " Ravi ",
  ]);
const begin = () =>
  db.query<{ result: { allowed: boolean; attemptId: string; email: string } }>(
    "select academy_begin_orbiter_email($1,$2,'current-grants') as result",
    [org, user],
  );

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, email text);
    create table organizations(id uuid primary key);
    create table organization_members(organization_id uuid, user_id uuid, role text, status text);
    create table profiles(id uuid primary key, email text, display_name text);
    create table academy_orbiter_invites(organization_id uuid, email text, status text);
    create table orbiter_tournament_access(id int, user_id uuid, status text, expires_at timestamptz, permissions text[]);
    create table test_audit(action text, metadata jsonb);
    create table test_actor(allowed boolean); insert into test_actor values(true);
    create function is_org_member(uuid,text) returns boolean language sql as 'select allowed from test_actor';
    create function assert_academy_admin(uuid) returns void language plpgsql as $$ begin
      if not (select allowed from test_actor) then raise exception 'forbidden'; end if;
    end $$;
    create function academy_record_audit_event(uuid,text,uuid,uuid,text,uuid,jsonb) returns void language sql
      as 'insert into test_audit values($2,$7)';
    insert into organizations values('${org}');
    insert into auth.users values('${user}','wrong@example.com'),('${other}','taken@example.com');
    insert into profiles values('${user}','wrong@example.com','Old name');
    insert into organization_members values('${org}','${user}','orbiter','active');
    insert into orbiter_tournament_access values(1,'${user}','revoked','2030-01-01',array['pairing','results']);
  `);
  await db.exec(
    readFileSync("db/migrations/20261105000000_orbiter_contact_notifications.sql", "utf8"),
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("arbiter contact integrity", () => {
  it("normalizes contact email and rejects invalid format", () => {
    expect(
      orbiterDetailsSchema.parse({
        userId: user,
        email: " Ravi@Example.com ",
        displayName: " Ravi ",
      }),
    ).toEqual({ userId: user, email: "ravi@example.com", displayName: "Ravi" });
    expect(
      orbiterDetailsSchema.safeParse({ userId: user, email: "wrong", displayName: null }).success,
    ).toBe(false);
  });
  it("corrects details while preserving Auth, assignments, expiry and permissions", async () => {
    const before = await db.query("select * from orbiter_tournament_access");
    await update(" corrected@example.com ");
    expect((await db.query("select email from academy_orbiter_contacts")).rows).toEqual([
      { email: "corrected@example.com" },
    ]);
    expect((await db.query("select * from orbiter_tournament_access")).rows).toEqual(before.rows);
    expect((await db.query("select email from auth.users where id=$1", [user])).rows).toEqual([
      { email: "wrong@example.com" },
    ]);
    expect((await db.query("select action from test_audit")).rows).toEqual([
      { action: "orbiter_details_updated" },
    ]);
  });
  it("rejects another account's email without changing saved contact", async () => {
    await expect(update("TAKEN@example.com")).rejects.toThrow(/another account/);
    expect((await db.query("select email from academy_orbiter_contacts")).rows).toEqual([
      { email: "corrected@example.com" },
    ]);
  });
  it("rejects pending invitation conflicts", async () => {
    await db.exec(
      `insert into academy_orbiter_invites values('${org}','pending@example.com','pending')`,
    );
    await expect(update("pending@example.com")).rejects.toThrow(/another account/);
  });
  it("rejects non-admin corrections", async () => {
    await db.exec("update test_actor set allowed=false where allowed=true");
    await expect(update("no@example.com")).rejects.toThrow(/forbidden/);
    await db.exec("update test_actor set allowed=true where allowed=false");
  });
  it("blocks a later pending invitation to an existing corrected contact", async () => {
    await expect(
      db.exec(
        `insert into academy_orbiter_invites values('${org}','corrected@example.com','pending')`,
      ),
    ).rejects.toThrow(/Arbiter contact/);
  });
  it("same details do not inflate contact revision", async () => {
    const before = (await db.query("select revision from academy_orbiter_contacts")).rows;
    await update("corrected@example.com");
    expect((await db.query("select revision from academy_orbiter_contacts")).rows).toEqual(before);
  });
  it("reserves corrected recipient only and prevents immediate repeated sends", async () => {
    const first = (await begin()).rows[0]?.result;
    expect(first).toMatchObject({ allowed: true, email: "corrected@example.com" });
    expect((await begin()).rows[0]?.result.allowed).toBe(false);
  });
  it("failed email retries reuse the attempt without duplicating or revoking access", async () => {
    const previous = await db.query<{ id: string }>(
      "select id from academy_orbiter_email_attempts",
    );
    const id = previous.rows[0]?.id;
    await db.query("select academy_finish_orbiter_email($1,$2,'failed','network error',null)", [
      org,
      id,
    ]);
    await db.exec(
      "update academy_orbiter_email_attempts set started_at=now()-interval '2 minutes' where status='failed'",
    );
    expect((await begin()).rows[0]?.result.attemptId).toBe(id);
    expect(
      (await db.query("select count(*)::int as count from academy_orbiter_email_attempts")).rows,
    ).toEqual([{ count: 1 }]);
    expect((await db.query("select status from orbiter_tournament_access")).rows).toEqual([
      { status: "revoked" },
    ]);
  });
  it("explicit resend after acceptance creates a fresh provider key", async () => {
    const id = (await db.query<{ id: string }>("select id from academy_orbiter_email_attempts"))
      .rows[0]?.id;
    await db.query("select academy_finish_orbiter_email($1,$2,'accepted',null,'message')", [
      org,
      id,
    ]);
    await db.exec(
      "update academy_orbiter_email_attempts set started_at=now()-interval '2 minutes' where status='accepted'",
    );
    const result = (await begin()).rows[0]?.result;
    expect(result?.allowed).toBe(true);
    expect(result?.attemptId).not.toBe(id);
  });
  it("a correction immediately reserves only the new recipient, not the old address", async () => {
    await update("new-corrected@example.com");
    const result = (await begin()).rows[0]?.result;
    expect(result).toMatchObject({ allowed: true, email: "new-corrected@example.com" });
  });
  it("authenticated clients cannot forge delivery acceptance", async () => {
    const permissions = await db.query<{ allowed: boolean }>(
      "select has_function_privilege('authenticated','academy_finish_orbiter_email(uuid,uuid,text,text,text)','execute') as allowed",
    );
    expect(permissions.rows[0]?.allowed).toBe(false);
  });
});
