// Regression for production run 0d0bbfc5: fide_activate_import died with
// 57014 "canceling statement due to statement timeout". PostgREST arms the
// 8s timeout when the RPC statement starts and it cannot be extended from
// inside the function, so the fix (migration
// 20261103000000_fide_activation_shadow_swap.sql) builds the next list —
// trigram index included — during the small batch uploads and reduces
// activation to validation plus a metadata-only table swap.
// SQL tests run the REAL migration files in an in-memory PostgreSQL (PGlite).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";

const MIGRATIONS = [
  "20261028000000_player_identifier_lookup.sql",
  "20261030000000_fide_import_workflow.sql",
  "20261031000000_fide_storage_preflight.sql",
  "20261101000000_fide_import_scope.sql",
  "20261102000000_fide_start_import_safeupdate.sql",
  "20261103000000_fide_activation_shadow_swap.sql",
];
const USER = "00000000-0000-0000-0000-000000000001";

let db: PGlite;

async function freshDb() {
  db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    insert into auth.users values ('${USER}');
  `);
  for (const file of MIGRATIONS) {
    let sql = readFileSync(join(process.cwd(), "db/migrations", file), "utf8");
    // The lookup migration also indexes players; only its FIDE table part applies.
    if (file.startsWith("20261028")) sql = sql.split("-- One FIDE ID per player")[0]!;
    await db.exec(sql);
  }
}

const n = async (sql: string) => Number((await db.query<{ n: number }>(sql)).rows[0]!.n);

async function start(): Promise<string> {
  const r = await db.query<{ id: string }>(
    `select public.fide_start_import('2026-10-01', '${USER}') as id`,
  );
  return r.rows[0]!.id;
}

/** Loads `count` rows into the shadow the same way batch upserts do. */
async function stage(count: number) {
  await db.query(
    `insert into public.fide_rating_list_next (fide_id, name, federation, list_period)
     select g, 'Player ' || g, 'IND', '2026-10-01' from generate_series(10001, 10000 + $1) as g
     on conflict (fide_id) do nothing`,
    [count],
  );
}

beforeEach(freshDb, 30_000);

describe("fide shadow-swap activation (run 0d0bbfc5 regression)", () => {
  it("a timeout armed when the RPC statement starts rolls back: previous live list, policy, shadow and run state unchanged", async () => {
    await db.exec(`insert into fide_rating_list (fide_id, name, federation, list_period)
                   values (999, 'Previous List Player', 'IND', '2026-09-01')`);
    const runId = await start();
    await stage(5000);

    // Same mechanism as production: the budget is armed by the session before
    // the RPC statement begins; nothing inside the function can extend it.
    // A trigger on the run row makes the activation fail with the exact
    // production error (57014) mid-transaction, after the swap statements —
    // PGlite does not enforce statement_timeout itself.
    await db.exec(`
      create or replace function public.test_slow() returns trigger
      language plpgsql as $t$ begin
        raise exception 'canceling statement due to statement timeout' using errcode = '57014';
      end $t$;
      create trigger test_slow before update on public.fide_import_runs
        for each row execute function test_slow();
    `);
    await expect(
      db.query(`select public.fide_activate_import($1, 10)`, [runId]),
    ).rejects.toMatchObject({ code: "57014" });

    // The previous active list is untouched (no staged row leaked in), its
    // search index and public-read policy survived, the shadow is preserved
    // for diagnostics, and the run is still running.
    expect(await n(`select count(*) as n from fide_rating_list`)).toBe(1);
    expect(await n(`select count(*) as n from fide_rating_list where fide_id = 999`)).toBe(1);
    expect(await n(`select count(*) as n from fide_rating_list_next`)).toBe(5000);
    expect(
      await n(`select count(*) as n from pg_indexes where tablename = 'fide_rating_list'
               and indexname = 'fide_rating_list_name_trgm_idx'`),
    ).toBe(1);
    const run = await db.query<{ status: string }>(
      `select status from fide_import_runs where id = '${runId}'`,
    );
    expect(run.rows[0]!.status).toBe("running");
  });

  it("the retry activates atomically: full swap, working rebuilt index, public read restored, shadow cleared", async () => {
    await db.exec(`insert into fide_rating_list (fide_id, name, federation, list_period)
                   values (999, 'Previous List Player', 'IND', '2026-09-01')`);
    const runId = await start();
    await stage(5000);

    await db.exec(`
      create or replace function public.test_slow() returns trigger
      language plpgsql as $t$ begin
        raise exception 'canceling statement due to statement timeout' using errcode = '57014';
      end $t$;
      create trigger test_slow before update on public.fide_import_runs
        for each row execute function test_slow();
    `);
    await expect(
      db.query(`select public.fide_activate_import($1, 10)`, [runId]),
    ).rejects.toMatchObject({ code: "57014" });
    await db.exec(`drop trigger test_slow on public.fide_import_runs; drop function test_slow()`);

    const r = await db.query<{ r: unknown }>(`select public.fide_activate_import($1, 10) as r`, [
      runId,
    ]);
    expect(r.rows[0]!.r).toEqual({ imported: 5000, duplicates: 0 });

    expect(await n(`select count(*) as n from fide_rating_list`)).toBe(5000);
    expect(await n(`select count(*) as n from fide_rating_list where fide_id = 999`)).toBe(0);
    // The swap consumed the shadow; the next start recreates it.
    expect(
      await n(
        `select count(*) as n from pg_class where oid = to_regclass('public.fide_rating_list_next')`,
      ),
    ).toBe(0);
    const run = await db.query<{ status: string; rows_imported: number }>(
      `select status, rows_imported from fide_import_runs where id = '${runId}'`,
    );
    expect(run.rows[0]!.status).toBe("completed");
    expect(run.rows[0]!.rows_imported).toBe(5000);

    // The renamed table keeps the trigram index under the live name, the
    // public-read policy, and the anon grant — search works for spectators.
    expect(
      await n(`select count(*) as n from pg_indexes where tablename = 'fide_rating_list'
               and indexname = 'fide_rating_list_name_trgm_idx'`),
    ).toBe(1);
    expect(
      await n(`select count(*) as n from pg_policies where tablename = 'fide_rating_list'
               and policyname = 'fide_rating_list_read'`),
    ).toBe(1);
    await db.exec(`set role anon`);
    expect(
      await n(`select count(*) as n from fide_rating_list where lower(name) like '%player 10042%'`),
    ).toBe(1);
    await db.exec(`reset role`);
  });

  it("the shadow is never publicly readable while the import builds", async () => {
    await start();
    await stage(10);
    await db.exec(`set role anon`);
    await expect(db.query(`select count(*) from fide_rating_list_next`)).rejects.toThrow();
    await db.exec(`reset role`);
  });

  it("both validation guards still refuse activation and keep the live list", async () => {
    const runId = await start();
    await stage(5);
    await expect(db.query(`select public.fide_activate_import($1, 10)`, [runId])).rejects.toThrow(
      /minimum/,
    );
    expect(await n(`select count(*) as n from fide_rating_list`)).toBe(0);
    expect(await n(`select count(*) as n from fide_rating_list_next`)).toBe(5);
  });

  it("fail/abort drops the shadow and keeps the live list; the next start recreates an empty one", async () => {
    await db.exec(`insert into fide_rating_list (fide_id, name, federation, list_period)
                   values (999, 'Previous List Player', 'IND', '2026-09-01')`);
    const runId = await start();
    await stage(5000);
    await db.query(`select public.fide_fail_import($1, 'test abort')`, [runId]);
    expect(await n(`select count(*) as n from fide_rating_list`)).toBe(1);
    expect(
      await n(
        `select count(*) as n from pg_class where oid = to_regclass('public.fide_rating_list_next')`,
      ),
    ).toBe(0);

    const run2 = await start();
    expect(run2).not.toBe(runId);
    expect(await n(`select count(*) as n from fide_rating_list_next`)).toBe(0);
  });
});
