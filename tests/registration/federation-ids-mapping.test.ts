import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const org = "00000000-0000-0000-0000-000000000001";
const form = "00000000-0000-0000-0000-000000000002";
const registration = "00000000-0000-0000-0000-000000000003";
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create type public.registration_field_type as enum ('text');
    create table players (id uuid primary key default gen_random_uuid(), organization_id uuid, name text, rating int, dob date, phone text, email text, federation text, club_id uuid, external_id text, player_type text default 'generic', created_at timestamptz default now());
    create table clubs (id uuid default gen_random_uuid(), organization_id uuid, name text);
    create table registrations (id uuid primary key, organization_id uuid, form_id uuid, player_id uuid, full_name text, rating int, dob date, phone text, email text, federation text, external_id text, answers jsonb);
    create table registration_form_fields (form_id uuid, field_key text, field_type public.registration_field_type);
    grant select, insert, update on players, registrations, registration_form_fields, clubs to authenticated;
    alter table players enable row level security;
    alter table registrations enable row level security;
    insert into registrations (id, organization_id, form_id, full_name, answers) values ('${registration}', '${org}', '${form}', 'Participant', '{}');
  `);
  await db.exec(readFileSync("db/migrations/20261104000000_player_federation_ids.sql", "utf8"));
  await db.exec(
    `insert into registration_form_fields values ('${form}', 'ids', 'player_federation_ids')`,
  );
}, 30_000);
afterEach(async () => {
  await db.close();
});

async function submit(ids: Record<string, string>) {
  await db.query(`update registrations set answers = $1 where id = '${registration}'`, [{ ids }]);
}
async function resolve() {
  return (
    await db.query<{ id: string }>(`select registration_resolve_player('${registration}') as id`)
  ).rows[0]?.id;
}

describe("transactional federation identifier mapping", () => {
  it("creates one player with all IDs and keeps approval idempotent", async () => {
    await submit({ fide_id: "577037219", aicf_id: "AICF/1234", ksca_id: "KSCA-1234" });
    const id = await resolve();
    expect(await resolve()).toBe(id);
    const rows = (await db.query("select fide_id, aicf_id, ksca_id, external_id from players"))
      .rows;
    expect(rows).toEqual([
      { fide_id: "577037219", aicf_id: "AICF/1234", ksca_id: "KSCA-1234", external_id: null },
    ]);
  });
  it("links by exact FIDE ID without creating a duplicate", async () => {
    await db.exec(
      `insert into players (organization_id, name, fide_id) values ('${org}', 'Original', '577037219')`,
    );
    await submit({ fide_id: "577037219", aicf_id: "AICF/1234" });
    await resolve();
    expect((await db.query("select name, aicf_id from players")).rows).toEqual([
      { name: "Original", aicf_id: "AICF/1234" },
    ]);
  });
  it("preserves legacy verified External ID and flags a conflict", async () => {
    await db.exec(
      `insert into players (organization_id, name, player_type, external_id, email) values ('${org}', 'Original', 'fide', '577037219', 'same@example.com'); update registrations set email = 'same@example.com' where id = '${registration}'`,
    );
    await submit({ fide_id: "123456" });
    await expect(resolve()).rejects.toThrow(/Identifier conflict/);
    expect((await db.query("select external_id, fide_id from players")).rows).toEqual([
      { external_id: "577037219", fide_id: null },
    ]);
  });
  it("links the earliest player when several share an email and no IDs are submitted", async () => {
    await db.exec(
      `insert into players (organization_id, name, email, created_at) values ('${org}', 'Older', 'family@example.com', now() - interval '1 day'), ('${org}', 'Newer', 'family@example.com', now()); update registrations set email = 'family@example.com' where id = '${registration}'`,
    );
    await submit({});
    const id = await resolve();
    expect((await db.query(`select name from players where id = '${id}'`)).rows).toEqual([
      { name: "Older" },
    ]);
  });
  it("rejects duplicate manual IDs on new player writes", async () => {
    await db.exec(
      `insert into players (organization_id, name, aicf_id) values ('${org}', 'Original', 'AICF/1234')`,
    );
    await expect(
      db.exec(
        `insert into players (organization_id, name, aicf_id) values ('${org}', 'Duplicate', 'AICF/1234')`,
      ),
    ).rejects.toThrow(/Identifier conflict/);
  });
  it("links an exact AICF match and preserves the existing player's fields", async () => {
    await db.exec(
      `insert into players (organization_id, name, aicf_id, fide_id) values ('${org}', 'Original', 'AICF/1234', '577037219')`,
    );
    await submit({ aicf_id: "AICF/1234" });
    await resolve();
    expect((await db.query("select name, aicf_id, fide_id from players")).rows).toEqual([
      { name: "Original", aicf_id: "AICF/1234", fide_id: "577037219" },
    ]);
  });
  it("rolls back acceptance when AICF and FIDE IDs identify different players", async () => {
    await db.exec(
      `insert into players (organization_id, name, aicf_id) values ('${org}', 'AICF owner', 'AICF/1234');
       insert into players (organization_id, name, fide_id) values ('${org}', 'FIDE owner', '577037219')`,
    );
    await submit({ aicf_id: "AICF/1234", fide_id: "577037219" });
    await expect(resolve()).rejects.toThrow(/Identifier conflict/);
    expect((await db.query("select player_id from registrations")).rows).toEqual([
      { player_id: null },
    ]);
    expect((await db.query("select id from players")).rows).toHaveLength(2);
  });
  it("never clears an existing identifier", async () => {
    await db.exec(
      `insert into players (organization_id, name, fide_id) values ('${org}', 'Original', '577037219')`,
    );
    await expect(
      db.exec("update players set fide_id = null where name = 'Original'"),
    ).rejects.toThrow(/Identifier conflict/);
  });
  it("preserves blank submissions and existing players", async () => {
    await submit({});
    await resolve();
    expect((await db.query("select fide_id, aicf_id, ksca_id from players")).rows).toEqual([
      { fide_id: null, aicf_id: null, ksca_id: null },
    ]);
  });
  it("refuses unrelated answer properties as player columns", async () => {
    await submit({ organization_id: "other", email: "other@example.com" });
    await resolve();
    expect((await db.query("select organization_id, email from players")).rows).toEqual([
      { organization_id: org, email: null },
    ]);
  });
  it("does not bypass RLS for authenticated callers", async () => {
    await db.exec("set role authenticated");
    await expect(resolve()).rejects.toThrow(/REGISTRATION_NOT_FOUND/);
    await db.exec("reset role");
    expect((await db.query("select id from players")).rows).toHaveLength(0);
  });
  it("does not grant anonymous player access", async () => {
    await db.exec("set role anon");
    await expect(resolve()).rejects.toThrow(/permission denied/);
  });
  it("adds KSCA to a matched existing player without changing their other identifiers", async () => {
    await db.exec(
      `insert into players (organization_id, name, email, fide_id) values ('${org}', 'Original', 'same@example.com', '577037219'); update registrations set email = 'same@example.com' where id = '${registration}'`,
    );
    await submit({ ksca_id: "KSCA-1234" });
    await resolve();
    expect((await db.query("select name, fide_id, ksca_id from players")).rows).toEqual([
      { name: "Original", fide_id: "577037219", ksca_id: "KSCA-1234" },
    ]);
    await submit({ ksca_id: "" });
    await resolve();
    expect((await db.query("select ksca_id from players")).rows).toEqual([
      { ksca_id: "KSCA-1234" },
    ]);
    await submit({ ksca_id: "KSCA-5678" });
    await expect(resolve()).rejects.toThrow(/Identifier conflict/);
    expect((await db.query("select ksca_id from players")).rows).toEqual([
      { ksca_id: "KSCA-1234" },
    ]);
  });
  it("links exact KSCA and preserves existing name, FIDE, AICF and External ID", async () => {
    await db.exec(
      `insert into players (organization_id, name, ksca_id, fide_id, aicf_id, external_id) values ('${org}', 'Original', 'KSCA-1234', '577037219', 'AICF/1234', 'CFC-456')`,
    );
    await submit({ ksca_id: "KSCA-1234" });
    const id = await resolve();
    expect(await resolve()).toBe(id);
    expect(
      (await db.query("select name, ksca_id, fide_id, aicf_id, external_id from players")).rows,
    ).toEqual([
      {
        name: "Original",
        ksca_id: "KSCA-1234",
        fide_id: "577037219",
        aicf_id: "AICF/1234",
        external_id: "CFC-456",
      },
    ]);
  });
  it("rejects duplicate KSCA in the same organization", async () => {
    await db.exec(
      `insert into players (organization_id, name, ksca_id) values ('${org}', 'Original', 'KSCA-1234')`,
    );
    await expect(
      db.exec(
        `insert into players (organization_id, name, ksca_id) values ('${org}', 'Duplicate', 'KSCA-1234')`,
      ),
    ).rejects.toThrow(/Identifier conflict/);
    expect((await db.query("select name from players")).rows).toEqual([{ name: "Original" }]);
  });
  it("never links a KSCA match from another organization", async () => {
    await db.exec(
      `insert into players (organization_id, name, ksca_id) values ('00000000-0000-0000-0000-000000000099', 'Other org', 'KSCA-1234')`,
    );
    await submit({ ksca_id: "KSCA-1234" });
    await resolve();
    expect(
      (await db.query("select name, organization_id from players order by name")).rows,
    ).toEqual([
      { name: "Other org", organization_id: "00000000-0000-0000-0000-000000000099" },
      { name: "Participant", organization_id: org },
    ]);
  });
  it("rolls back when KSCA and AICF belong to different players", async () => {
    await db.exec(
      `insert into players (organization_id, name, ksca_id) values ('${org}', 'KSCA owner', 'KSCA-1234'); insert into players (organization_id, name, aicf_id) values ('${org}', 'AICF owner', 'AICF/1234')`,
    );
    await submit({ ksca_id: "KSCA-1234", aicf_id: "AICF/1234" });
    await expect(resolve()).rejects.toThrow(/Identifier conflict/);
    expect((await db.query("select player_id from registrations")).rows).toEqual([
      { player_id: null },
    ]);
  });
  it("refuses replacing or clearing a stored KSCA ID", async () => {
    await db.exec(
      `insert into players (organization_id, name, ksca_id) values ('${org}', 'Original', 'KSCA-1234')`,
    );
    await expect(
      db.exec("update players set ksca_id = 'KSCA-5678' where name = 'Original'"),
    ).rejects.toThrow(/Identifier conflict/);
    await expect(
      db.exec("update players set ksca_id = null where name = 'Original'"),
    ).rejects.toThrow(/Identifier conflict/);
    expect((await db.query("select ksca_id from players")).rows).toEqual([
      { ksca_id: "KSCA-1234" },
    ]);
  });
  it("maps legacy KSCA registration fields to ksca_id only", async () => {
    await db.exec(`insert into registration_form_fields values ('${form}', 'ksca_id', 'text')`);
    await db.query(`update registrations set answers = $1 where id = '${registration}'`, [
      { ksca_id: "KSCA-1234" },
    ]);
    await resolve();
    expect(
      (await db.query("select ksca_id, fide_id, aicf_id, external_id from players")).rows,
    ).toEqual([{ ksca_id: "KSCA-1234", fide_id: null, aicf_id: null, external_id: null }]);
  });
  it("resolves an existing form without any KSCA field and ignores undeclared KSCA answers", async () => {
    await db.exec(
      `delete from registration_form_fields where form_id = '${form}'; insert into registration_form_fields values ('${form}', 'full_name', 'text')`,
    );
    await db.query(`update registrations set answers = $1 where id = '${registration}'`, [
      { full_name: "Participant", ksca_id: "KSCA-9999" },
    ]);
    await resolve();
    expect((await db.query("select name, ksca_id from players")).rows).toEqual([
      { name: "Participant", ksca_id: null },
    ]);
  });
  it("denies unauthorized authenticated direct player writes and registration decisions", async () => {
    await submit({ ksca_id: "KSCA-1234" });
    await db.exec("set role authenticated");
    await expect(
      db.exec(
        `insert into players (organization_id, name, ksca_id) values ('${org}', 'Unauthorized', 'KSCA-1234')`,
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(resolve()).rejects.toThrow(/REGISTRATION_NOT_FOUND/);
    await db.exec("reset role");
    expect((await db.query("select id from players")).rows).toHaveLength(0);
  });
});
