import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

const migration = "db/migrations/20261112000100_archive_flag_separate_from_status.sql";
const rollback = "db/rollbacks/20261112000100_archive_flag_separate_from_status_down.sql";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let db: PGlite;

beforeEach(async () => {
  db = new PGlite();
  // Minimal stand-ins: only the columns the migration reads or adds.
  await db.exec(`create schema auth; create table auth.users(id uuid primary key);
    create table public.events(id uuid primary key, organization_id uuid, status text not null,
      is_public boolean default true, updated_at timestamptz not null default now());
    create table public.tournaments(id uuid primary key, organization_id uuid, event_id uuid,
      status text not null, is_public boolean default true, updated_at timestamptz not null default now());`);
  await db.query(
    `insert into public.events(id,status,updated_at) values
      ($1,'archived','2026-05-01'),($2,'published','2026-05-02'),($3,'draft','2026-05-03')`,
    [id(1), id(2), id(3)],
  );
  await db.query(
    `insert into public.tournaments(id,event_id,status) values
      ($1,$4,'draft'),($2,$4,'registration'),($3,$4,'finished'),($5,null,'archived')`,
    [id(11), id(12), id(13), id(2), id(14)],
  );
});

const statuses = async (t: string) =>
  (await db.query<{ id: string; status: string }>(`select id,status from public.${t} order by id`))
    .rows;

describe("archive flag migration", { timeout: 30_000 }, () => {
  it("has a version no other migration uses", () => {
    const versions = readdirSync("db/migrations")
      .filter((f) => f.endsWith(".sql"))
      .map((f) => f.slice(0, 14));
    expect(versions.filter((v) => v === "20261112000100")).toHaveLength(1);
  });

  it("flags legacy archived rows and changes no status or visibility", async () => {
    const beforeE = await statuses("events");
    const beforeT = await statuses("tournaments");
    await db.exec(readFileSync(migration, "utf8"));
    expect(await statuses("events")).toEqual(beforeE);
    expect(await statuses("tournaments")).toEqual(beforeT);
    const flagged = await db.query<{ id: string; archived_at: string | null }>(
      "select id, archived_at from public.events order by id",
    );
    expect(flagged.rows.map((r) => r.archived_at !== null)).toEqual([true, false, false]);
    const pub = await db.query<{ n: number }>(
      "select count(*)::int n from public.tournaments where is_public",
    );
    expect(pub.rows[0]?.n).toBe(4);
  });

  it("rolls back cleanly when only legacy archives exist", async () => {
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec(readFileSync(rollback, "utf8"));
    const cols = await db.query(
      "select 1 from information_schema.columns where column_name='archived_at'",
    );
    expect(cols.rows).toHaveLength(0);
    expect((await statuses("events"))[0]?.status).toBe("archived");
  });

  it("rollback aborts unchanged when a row is archived only by the flag", async () => {
    await db.exec(readFileSync(migration, "utf8"));
    await db.query("update public.events set archived_at=now() where id=$1", [id(2)]);
    await expect(db.exec(readFileSync(rollback, "utf8"))).rejects.toThrow(/rollback refused/);
    await db.exec("rollback").catch(() => undefined);
    const row = await db.query<{ status: string; archived_at: string | null }>(
      "select status, archived_at from public.events where id=$1",
      [id(2)],
    );
    expect(row.rows[0]?.status).toBe("published");
    expect(row.rows[0]?.archived_at).not.toBeNull();
  });
});
