import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  canOfferExistingAccountLink,
  classifyDetailsConflict,
  describeLinkResult,
  linkExistingAccountSchema,
} from "@/services/academy/orbiter-details";

// Isolated in-memory Postgres; no emails are sent (the RPC never sends mail).
const org = "11111111-1111-4111-8111-111111111111";
const otherOrg = "11111111-1111-4111-8111-999999999999";
const source = "22222222-2222-4222-8222-222222222222"; // mistaken Arbiter record
const owner = "33333333-3333-4333-8333-333333333333"; // owns THIS academy
const elsewhere = "44444444-4444-4444-8444-444444444444"; // owner of another academy
const arbiter = "55555555-5555-4555-8555-555555555555"; // already Arbiter here
const t1 = "aaaaaaaa-0000-4000-8000-000000000001";
const t2 = "aaaaaaaa-0000-4000-8000-000000000002";
let db: PGlite;

const link = (email: string, from = source) =>
  db
    .query<{ r: Record<string, unknown> }>(
      "select academy_link_orbiter_existing_account($1,$2,$3) as r",
      [org, from, email],
    )
    .then((x) => x.rows[0]?.r);
const correct = (email: string) =>
  db.query("select academy_update_orbiter_details($1,$2,$3,null)", [org, source, email]);
const rows = (sql: string) => db.query(sql).then((x) => x.rows);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated; create role service_role; create role anon;
    create schema auth;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create table auth.users(id uuid primary key, email text, encrypted_password text);
    create type org_role as enum ('owner','admin','member','orbiter');
    create type orbiter_permission as enum ('pairing','results');
    create table organizations(id uuid primary key);
    create table organization_members(organization_id uuid, user_id uuid, role org_role,
      status text default 'active', must_change_password boolean not null default false,
      primary key (organization_id, user_id));
    create table profiles(id uuid primary key, email text, display_name text);
    create table academy_orbiter_invites(organization_id uuid, email text, status text);
    create table orbiter_tournament_access(id uuid primary key default gen_random_uuid(),
      organization_id uuid, tournament_id uuid, event_id uuid, user_id uuid, status text,
      expires_at timestamptz, unique (tournament_id, user_id));
    create table orbiter_permissions(access_id uuid, permission orbiter_permission,
      unique (access_id, permission));
    create table test_audit(action text, target uuid, metadata jsonb);
    create table test_actor(allowed boolean); insert into test_actor values(true);
    create function is_org_member(uuid,text) returns boolean language sql as 'select allowed from test_actor';
    create function assert_academy_admin(uuid) returns void language plpgsql as $$ begin
      if not (select allowed from test_actor) then raise exception 'forbidden'; end if;
    end $$;
    create function academy_record_audit_event(uuid,text,uuid,uuid,text,uuid,jsonb) returns void
      language sql as 'insert into test_audit values($2,$3,$7)';
    -- Mirrors the production upsert keyed by (target, user).
    create function apply_orbiter_target_assignment(_org uuid,_user uuid,_t uuid,_e uuid,
      _exp timestamptz,_p orbiter_permission[]) returns uuid language plpgsql as $$
    declare _id uuid; begin
      insert into orbiter_tournament_access(organization_id,tournament_id,event_id,user_id,status,expires_at)
        values(_org,_t,_e,_user,'active',_exp)
        on conflict (tournament_id,user_id) do update set status='active', expires_at=excluded.expires_at
        returning id into _id;
      delete from orbiter_permissions where access_id=_id;
      insert into orbiter_permissions select _id, p from unnest(_p) p;
      insert into test_audit values('orbiter_tournament_access_granted',_user,null);
      return _id; end $$;

    insert into organizations values('${org}'),('${otherOrg}');
    insert into auth.users values
      ('${source}','typo@example.com','x'),('${owner}','owner@example.com','pw-owner'),
      ('${elsewhere}','coach@example.com','pw-coach'),('${arbiter}','arb@example.com','pw-arb');
    insert into profiles values('${source}','typo@example.com',null);
    insert into organization_members(organization_id,user_id,role) values
      ('${org}','${source}','orbiter'),('${org}','${owner}','owner'),
      ('${otherOrg}','${elsewhere}','owner'),('${org}','${arbiter}','orbiter');
    insert into orbiter_tournament_access(id,organization_id,tournament_id,user_id,status,expires_at) values
      ('bbbbbbbb-0000-4000-8000-000000000001','${org}','${t1}','${source}','active','2099-01-01'),
      ('bbbbbbbb-0000-4000-8000-000000000002','${org}','${t2}','${source}','active',null),
      ('bbbbbbbb-0000-4000-8000-000000000003','${org}','${t2}','${arbiter}','active','2098-05-05');
    insert into orbiter_permissions values
      ('bbbbbbbb-0000-4000-8000-000000000001','pairing'),
      ('bbbbbbbb-0000-4000-8000-000000000001','results'),
      ('bbbbbbbb-0000-4000-8000-000000000002','results'),
      ('bbbbbbbb-0000-4000-8000-000000000003','pairing');
  `);
  await db.exec(
    readFileSync("db/migrations/20261105000000_orbiter_contact_notifications.sql", "utf8"),
  );
  await db.exec(
    readFileSync("db/migrations/20261106000000_orbiter_link_existing_account.sql", "utf8"),
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("correcting an Arbiter email that belongs to an existing account", () => {
  it("reports an existing account instead of a generic conflict, without saving", async () => {
    await expect(correct("coach@example.com")).rejects.toMatchObject({ hint: "existing_account" });
    expect(await rows("select * from academy_orbiter_contacts")).toEqual([]);
    expect(canOfferExistingAccountLink(classifyDetailsConflict("existing_account"))).toBe(true);
  });

  it("ambiguous or unknown conflicts are never auto-associated", () => {
    expect(canOfferExistingAccountLink(classifyDetailsConflict("pending_invite"))).toBe(false);
    expect(canOfferExistingAccountLink(classifyDetailsConflict("ambiguous_identity"))).toBe(false);
    expect(canOfferExistingAccountLink(classifyDetailsConflict(undefined))).toBe(false);
  });

  it("pending invitation conflicts are flagged with their own reason", async () => {
    await db.exec(
      `insert into academy_orbiter_invites values('${org}','invited@example.com','pending')`,
    );
    await expect(correct("invited@example.com")).rejects.toMatchObject({ hint: "pending_invite" });
  });

  it("genuinely new email still saves as a contact correction (Auth untouched)", async () => {
    await correct("fresh@example.com");
    expect(await rows("select email from academy_orbiter_contacts")).toEqual([
      { email: "fresh@example.com" },
    ]);
    expect(await rows(`select email from auth.users where id='${source}'`)).toEqual([
      { email: "typo@example.com" },
    ]);
  });
});

describe("explicit link to an existing account", () => {
  it("academy owner keeps ownership; nothing is downgraded or granted", async () => {
    expect(await link("owner@example.com")).toMatchObject({
      state: "already_staff",
      role: "owner",
    });
    expect(
      await rows(`select role::text from organization_members where user_id='${owner}'`),
    ).toEqual([{ role: "owner" }]);
    expect(await rows(`select 1 from orbiter_tournament_access where user_id='${owner}'`)).toEqual(
      [],
    );
  });

  it("existing user in another academy gets scoped Arbiter access only here", async () => {
    const result = await link(" Coach@Example.com ");
    expect(result).toMatchObject({ state: "linked", userId: elsewhere, added: 2, skipped: 0 });
    expect(
      await rows(
        `select organization_id::text as org, role::text, must_change_password from organization_members where user_id='${elsewhere}' order by role::text desc`,
      ),
    ).toEqual([
      { org: otherOrg, role: "owner", must_change_password: false },
      { org, role: "orbiter", must_change_password: false },
    ]);
    const grants = await rows(
      `select organization_id::text as org, expires_at from orbiter_tournament_access where user_id='${elsewhere}'`,
    );
    expect(grants).toHaveLength(2);
    expect(grants.every((g) => (g as { org: string }).org === org)).toBe(true);
    // Sign-in email and password are untouched; no new Auth user.
    expect(
      await rows(`select email, encrypted_password from auth.users where id='${elsewhere}'`),
    ).toEqual([{ email: "coach@example.com", encrypted_password: "pw-coach" }]);
    expect(await rows("select count(*)::int as n from auth.users")).toEqual([{ n: 4 }]);
  });

  it("repeat / concurrent requests never duplicate membership or assignments", async () => {
    const [a, b] = await Promise.all([link("coach@example.com"), link("coach@example.com")]);
    expect(a).toMatchObject({ state: "linked", added: 0, skipped: 2 });
    expect(b).toMatchObject({ state: "linked", added: 0, skipped: 2 });
    expect(
      await rows(
        `select count(*)::int as n from organization_members where user_id='${elsewhere}'`,
      ),
    ).toEqual([{ n: 2 }]);
    expect(
      await rows(
        `select count(*)::int as n from orbiter_tournament_access where user_id='${elsewhere}'`,
      ),
    ).toEqual([{ n: 2 }]);
  });

  it("existing Arbiter here gets only missing assignments; own expiry and permissions kept", async () => {
    expect(await link("arb@example.com")).toMatchObject({ state: "linked", added: 1, skipped: 1 });
    expect(
      await rows(
        `select a.expires_at::date::text as exp, array_agg(p.permission::text) as perms
           from orbiter_tournament_access a join orbiter_permissions p on p.access_id=a.id
          where a.id='bbbbbbbb-0000-4000-8000-000000000003' group by a.expires_at`,
      ),
    ).toEqual([{ exp: "2098-05-05", perms: ["pairing"] }]);
  });

  it("source record, its grants and audit history are left intact", async () => {
    expect(
      await rows(
        `select count(*)::int as n from orbiter_tournament_access where user_id='${source}' and status='active'`,
      ),
    ).toEqual([{ n: 2 }]);
    expect(
      await rows(`select role::text from organization_members where user_id='${source}'`),
    ).toEqual([{ role: "orbiter" }]);
    const audit = (await rows("select action from test_audit")) as { action: string }[];
    expect(audit.some((r) => r.action === "orbiter_added")).toBe(true);
  });

  it("pending invite for the same address in this academy is superseded, not duplicated", async () => {
    await db.exec(
      `insert into auth.users values('66666666-6666-4666-8666-666666666666','invited@example.com','pw')`,
    );
    await link("invited@example.com");
    expect(
      await rows(`select status from academy_orbiter_invites where email='invited@example.com'`),
    ).toEqual([{ status: "superseded" }]);
  });

  it("unknown email returns no_account and creates nothing", async () => {
    expect(await link("nobody@example.com")).toEqual({ state: "no_account" });
  });

  it("ambiguous normalized Auth emails are rejected without creating access", async () => {
    const first = "77777777-7777-4777-8777-777777777777";
    const second = "88888888-8888-4888-8888-888888888888";
    await db.query("insert into auth.users values($1,$2,'pw'),($3,$4,'pw')", [
      first,
      "ambiguous@example.com",
      second,
      "AMBIGUOUS@example.com",
    ]);
    await expect(link("ambiguous@example.com")).rejects.toMatchObject({
      hint: "ambiguous_identity",
    });
    expect(
      await rows(`select 1 from organization_members where user_id in ('${first}','${second}')`),
    ).toEqual([]);
    expect(
      await rows(
        `select 1 from orbiter_tournament_access where user_id in ('${first}','${second}')`,
      ),
    ).toEqual([]);
  });

  it("non-admins cannot link or probe account existence", async () => {
    await db.exec("update test_actor set allowed=false");
    await expect(link("coach@example.com")).rejects.toThrow(/forbidden/);
    await expect(link("nobody@example.com")).rejects.toThrow(/forbidden/);
    await expect(correct("coach@example.com")).rejects.toThrow(/forbidden/);
    await db.exec("update test_actor set allowed=true");
  });

  it("anonymous role cannot execute the link function", async () => {
    const r = await rows(
      "select has_function_privilege('anon','academy_link_orbiter_existing_account(uuid,uuid,text)','execute') as ok",
    );
    expect(r).toEqual([{ ok: false }]);
  });

  it("only Arbiters of this academy can be the source", async () => {
    await expect(link("coach@example.com", owner)).rejects.toThrow(/not an Arbiter/);
  });
});

describe("organizer-facing outcome", () => {
  it("normalizes input email", () => {
    expect(linkExistingAccountSchema.parse({ userId: source, email: " A@B.com " }).email).toBe(
      "a@b.com",
    );
  });
  it("owner case is reported as unchanged, not as success", () => {
    expect(describeLinkResult({ state: "already_staff", userId: owner, role: "owner" }).ok).toBe(
      false,
    );
    expect(
      describeLinkResult({ state: "linked", userId: owner, added: 2, skipped: 0 }).message,
    ).toMatch(/2 assignments added/);
  });
});
