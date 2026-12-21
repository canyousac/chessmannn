// Regressions for the failed production India-only imports:
//  - f432bdeb: generic "Could not stage the imported rows." (code never logged)
//  - 5832d35b: staging upsert returned code "" — postgrest-js's shape for a
//    request that got no PostgreSQL answer (network failure or non-JSON 5xx).
// SQL tests run the REAL migration files in an in-memory PostgreSQL (PGlite).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import {
  FIDE_INTERNATIONAL_IMPORT_ENABLED,
  canActivateWithinQuota,
  committedPercent,
  dedupeFideBatch,
  isImportScopeEnabled,
  isTransientStagingError,
  rowMatchesScope,
  stagingDiagnostic,
  stagingFailureMessage,
  withStagingRetry,
  type StagingErrorInfo,
} from "@/lib/player-lookup/fide-import";
import { parseFideZip } from "@/lib/player-lookup/fide-zip";
import type { FideListRow } from "@/lib/player-lookup/fide-list";

const MIGRATIONS = [
  "20261028000000_player_identifier_lookup.sql",
  "20261030000000_fide_import_workflow.sql",
  "20261031000000_fide_storage_preflight.sql",
  "20261101000000_fide_import_scope.sql",
  "20261102000000_fide_start_import_safeupdate.sql",
];
const USER = "00000000-0000-0000-0000-000000000001";
const RUN_5832 = "5832d35b-6e8d-4c02-9cf0-f72310600953";

// Exactly what postgrest-js returned in run 5832d35b (code "", no PG answer).
const NETWORK_FAILURE: StagingErrorInfo = {
  code: "",
  message: "TypeError: fetch failed",
  details: "Caused by: SocketError: other side closed (UND_ERR_SOCKET)",
  hint: "",
  status: 0,
};
const GATEWAY_502: StagingErrorInfo = { code: undefined, message: "<html>502</html>", status: 502 };

let db: PGlite;
let template: Blob | File | undefined;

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

const row = (id: number, name = `Player ${id}`) => ({ fide_id: id, name, federation: "IND" });
type Row = ReturnType<typeof row>;

/** Same statement PostgREST issues for upsert(onConflict: run_id,fide_id). */
async function stage(runId: string, rows: Row[]) {
  const values: unknown[] = [];
  const tuples = rows.map((r, i) => {
    values.push(runId, r.fide_id, r.name, r.federation);
    const b = i * 4;
    return `($${b + 1}::uuid, $${b + 2}, $${b + 3}, $${b + 4})`;
  });
  await db.query(
    `insert into public.fide_rating_list_staging (run_id, fide_id, name, federation)
     values ${tuples.join(",")}
     on conflict (run_id, fide_id) do update set name = excluded.name`,
    values,
  );
}

/** Mirrors appendFideImportBatch: dedupe, (retried) upsert, then note progress. */
async function append(runId: string, rows: Row[], failFirst = 0) {
  const unique = dedupeFideBatch(rows);
  let calls = 0;
  const res = await withStagingRetry(
    async () => {
      calls += 1;
      if (calls <= failFirst) return NETWORK_FAILURE;
      await stage(runId, unique.rows);
      return null;
    },
    { sleep: async () => {} },
  );
  if (res.error) {
    await db.query(`select public.fide_fail_import($1, $2)`, [
      runId,
      stagingDiagnostic(res.error, res.attempts),
    ]);
    throw new Error("failed");
  }
  await db.query(`select public.fide_note_progress($1, $2)`, [runId, rows.length]);
  return unique;
}

async function start(): Promise<string> {
  const r = await db.query<{ id: string }>(
    `select public.fide_start_import('2026-10-01', '${USER}') as id`,
  );
  return r.rows[0]!.id;
}
const n = async (sql: string) => Number((await db.query<{ n: number }>(sql)).rows[0]!.n);

beforeAll(() => {
  template = undefined;
});
beforeEach(freshDb, 30_000);

describe("FIDE staging against the real migrations", () => {
  it("a transient no-answer failure is retried and the batch is staged exactly once", async () => {
    const runId = await start();
    await append(runId, [row(1), row(2)], 2);
    expect(await n(`select count(*) as n from fide_rating_list_staging`)).toBe(2);
    expect(await n(`select rows_received as n from fide_import_runs`)).toBe(2);
  });

  it("replay 5832d35b: persistent no-answer failure fails the run, cleans staging, keeps live list, records code/status", async () => {
    await db.exec(`insert into fide_rating_list (fide_id, name, federation, list_period)
                   values (999, 'Live', 'IND', '2026-09-01')`);
    const runId = await start();
    for (let b = 0; b < 40; b += 1) await append(runId, [row(b * 2 + 1), row(b * 2 + 2)]);
    await expect(append(runId, [row(1000)], 99)).rejects.toThrow();
    expect(await n(`select count(*) as n from fide_rating_list_staging`)).toBe(0);
    expect(await n(`select count(*) as n from fide_rating_list where fide_id = 999`)).toBe(1);
    const r = await db.query<{ status: string; error: string; rows_received: number }>(
      `select status, error, rows_received from fide_import_runs`,
    );
    expect(r.rows[0]!.status).toBe("failed");
    expect(r.rows[0]!.rows_received).toBe(80);
    expect(r.rows[0]!.error).toContain("code=none status=0 attempts=4");
  });

  it("repeated ID in one statement -> 21000; dedupe prevents it", async () => {
    const runId = await start();
    await expect(stage(runId, [row(1), row(1)])).rejects.toMatchObject({ code: "21000" });
    const ack = await append(runId, [row(1, "Old"), row(2), row(1, "New")]);
    expect(ack.duplicates).toBe(1);
  });

  it("a second concurrent start is refused", async () => {
    await start();
    await expect(start()).rejects.toMatchObject({ code: "23505" });
  });

  it("cleanup is scoped to the failed run", async () => {
    const a = await start();
    await append(a, [row(1)]);
    await db.exec(`update fide_import_runs set status = 'completed' where id = '${a}'`);
    const b = await start();
    await append(b, [row(5)]);
    await db.query(`select public.fide_fail_import($1, 'x')`, [a]);
    expect(
      await n(`select count(*) as n from fide_rating_list_staging where run_id = '${b}'`),
    ).toBe(1);
  });

  it("an aborted run refuses further batches", async () => {
    const runId = await start();
    await db.query(`select public.fide_fail_import($1, 'aborted')`, [runId]);
    await expect(db.query(`select public.fide_note_progress($1, 1)`, [runId])).rejects.toThrow(
      /not running/,
    );
  });

  it("activation refuses too-small lists and keeps the live list; success swaps atomically", async () => {
    await db.exec(`insert into fide_rating_list (fide_id, name, federation, list_period)
                   values (999, 'Live', 'IND', '2026-09-01')`);
    const runId = await start();
    await append(runId, [row(1), row(2), row(1)]);
    await expect(db.query(`select public.fide_activate_import($1, 10)`, [runId])).rejects.toThrow(
      /minimum/,
    );
    expect(await n(`select count(*) as n from fide_rating_list where fide_id = 999`)).toBe(1);
    // The server fails the run after a refused activation (finalizeFideImport).
    await db.query(`select public.fide_fail_import($1, 'refused')`, [runId]);
    const run2 = await start();
    await append(run2, [row(1), row(2), row(1)]);
    const r = await db.query<{ r: unknown }>(`select public.fide_activate_import($1, 1) as r`, [
      run2,
    ]);
    expect(r.rows[0]!.r).toEqual({ imported: 2, duplicates: 1 });
    expect(await n(`select count(*) as n from fide_rating_list`)).toBe(2);
  });
});

describe("FIDE staging error handling", () => {
  it("classifies a code-less error as transient and real SQL errors as permanent", () => {
    expect(isTransientStagingError(NETWORK_FAILURE)).toBe(true);
    expect(isTransientStagingError(GATEWAY_502)).toBe(true);
    expect(isTransientStagingError({ code: "57014", status: 500 })).toBe(true);
    expect(isTransientStagingError({ code: "21000", status: 500 })).toBe(false);
    expect(isTransientStagingError({ code: "23502", status: 400 })).toBe(false);
  });

  it("does not retry permanent SQL errors", async () => {
    let calls = 0;
    const res = await withStagingRetry(async () => {
      calls += 1;
      return { code: "21000", status: 500 };
    });
    expect(calls).toBe(1);
    expect(res.error?.code).toBe("21000");
  });

  it("gives up after 4 attempts on a persistent network failure", async () => {
    let calls = 0;
    const res = await withStagingRetry(
      async () => {
        calls += 1;
        return NETWORK_FAILURE;
      },
      { sleep: async () => {} },
    );
    expect(calls).toBe(4);
    expect(res.attempts).toBe(4);
  });

  it("user message names the failure kind and reference; diagnostic keeps code and status", () => {
    const msg = stagingFailureMessage(NETWORK_FAILURE, RUN_5832);
    expect(msg).toContain("connection to the database failed");
    expect(msg).toContain("5832d35b");
    expect(msg).not.toContain("UND_ERR_SOCKET");
    expect(stagingFailureMessage(GATEWAY_502, RUN_5832)).toContain("HTTP 502");
    expect(stagingDiagnostic(GATEWAY_502, 4)).toContain("code=none status=502 attempts=4");
  });
});

describe("FIDE import rules", () => {
  it("India-only keeps only IND; international stays disabled", () => {
    expect(rowMatchesScope({ federation: "IND" }, "IND")).toBe(true);
    expect(rowMatchesScope({ federation: "BAN" }, "IND")).toBe(false);
    expect(rowMatchesScope({ federation: null }, "IND")).toBe(false);
    expect(FIDE_INTERNATIONAL_IMPORT_ENABLED).toBe(false);
    expect(isImportScopeEnabled("ALL")).toBe(false);
  });

  it("capacity check refuses activation past the 450 MB safe limit", () => {
    expect(canActivateWithinQuota(440 * 1024 * 1024, 211_803)).not.toBeNull();
    expect(canActivateWithinQuota(36 * 1024 * 1024, 211_803)).toBeNull();
  });

  it("progress never shows 100% before activation", () => {
    expect(committedPercent({ committed: 211_803, duplicates: 0 }, 211_803, false)).toBe(99);
    expect(committedPercent({ committed: 0, duplicates: 0 }, 211_803, true)).toBe(100);
  });

  it("a failed batch is not counted as committed and stops the parse", async () => {
    void template;
    const { zipSync, strToU8 } = await import("fflate");
    const header =
      "ID Number      Name                                                         Fed Sex Tit  WTit OTit           FOA SRtng SGm SK RRtng RGm Rk BRtng BGm BK B-day Flag";
    const ln = (id: number) =>
      `${String(id).padEnd(15)}${`Player ${id}`.padEnd(61)}${"IND".padEnd(4)}${"M".padEnd(4)}${"".padEnd(29)}${"0".padEnd(6)}${"0".padEnd(4)}${"0".padEnd(3)}${"0".padEnd(6)}${"0".padEnd(4)}${"0".padEnd(3)}${"0".padEnd(6)}${"0".padEnd(4)}${"0".padEnd(3)}${"2000".padEnd(6)}`;
    const lines = [header, ...Array.from({ length: 25 }, (_, i) => ln(i + 1))].join("\n");
    const zip = new Blob([zipSync({ "players_list_foa.txt": strToU8(lines) })]);
    let committed = 0;
    let calls = 0;
    await expect(
      parseFideZip(
        zip,
        async (rows: FideListRow[]) => {
          calls += 1;
          if (calls === 3) throw new Error("batch failed");
          committed += rows.length;
        },
        { batchSize: 10, maxInFlight: 1 },
      ),
    ).rejects.toThrow("batch failed");
    expect(committed).toBe(20);
  });
});
