// Retry safety for run 5832d35b (ECONNRESET on a 2,000-row staging upsert).
// Runs the REAL migrations in an in-memory PostgreSQL (PGlite); never touches
// a real database.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import {
  FIDE_UPLOAD_CONCURRENCY,
  dedupeFideBatch,
  isTransientClientBatchError,
  isTransientStagingError,
  withClientBatchRetry,
  withStagingRetry,
  type StagingErrorInfo,
} from "@/lib/player-lookup/fide-import";

const MIGRATIONS = [
  "20261028000000_player_identifier_lookup.sql",
  "20261030000000_fide_import_workflow.sql",
  "20261031000000_fide_storage_preflight.sql",
  "20261101000000_fide_import_scope.sql",
  "20261102000000_fide_start_import_safeupdate.sql",
];
const USER = "00000000-0000-0000-0000-000000000001";

// Exact shape logged by Vercel for run 5832d35b.
const ECONNRESET: StagingErrorInfo = {
  code: "",
  message: "TypeError: fetch failed",
  details: "TypeError: fetch failed\n\nCaused by: Error: write ECONNRESET (ECONNRESET)",
  hint: "",
  status: 0,
};

let db: PGlite;
beforeEach(async () => {
  db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users (id uuid primary key);
    insert into auth.users values ('${USER}');
  `);
  for (const file of MIGRATIONS) {
    let sql = readFileSync(join(process.cwd(), "db/migrations", file), "utf8");
    if (file.startsWith("20261028")) sql = sql.split("-- One FIDE ID per player")[0]!;
    await db.exec(sql);
  }
}, 30_000);

const row = (id: number) => ({ fide_id: id, name: `Player ${id}`, federation: "IND" });
type Row = ReturnType<typeof row>;
const n = async (sql: string) => Number((await db.query<{ n: number }>(sql)).rows[0]!.n);

async function stage(runId: string, rows: Row[]) {
  const values: unknown[] = [];
  const tuples = rows.map((r, i) => {
    values.push(runId, r.fide_id, r.name, r.federation);
    const b = i * 4;
    return `($${b + 1}::uuid, $${b + 2}, $${b + 3}, $${b + 4})`;
  });
  await db.query(
    `insert into public.fide_rating_list_staging (run_id, fide_id, name, federation)
     values ${tuples.join(",")} on conflict (run_id, fide_id) do update set name = excluded.name`,
    values,
  );
}

/** Mirrors appendFideImportBatch: dedupe, retried upsert, absolute count. */
async function serverAppend(
  runId: string,
  rows: Row[],
  opts: { failUpserts?: number; loseResponse?: boolean } = {},
) {
  const unique = dedupeFideBatch(rows);
  let calls = 0;
  const res = await withStagingRetry(
    async () => {
      calls += 1;
      if (calls <= (opts.failUpserts ?? 0)) return ECONNRESET;
      await stage(runId, unique.rows);
      return null;
    },
    { sleep: async () => {} },
  );
  if (res.error) throw new Error("staging failed");
  const total = await n(
    `select count(*) as n from fide_rating_list_staging where run_id = '${runId}'`,
  );
  const upd = await db.query(
    `update fide_import_runs set rows_received = $1 where id = $2 and status = 'running' returning id`,
    [total, runId],
  );
  if (upd.rows.length === 0) throw new Error("run inactive");
  // Committed, but the browser never sees the answer.
  if (opts.loseResponse) throw new TypeError("Failed to fetch");
  return { committedTotal: total };
}

async function start() {
  const r = await db.query<{ id: string }>(
    `select public.fide_start_import('2026-10-01', '${USER}') as id`,
  );
  return r.rows[0]!.id;
}
const batch = (from: number, size: number) => Array.from({ length: size }, (_, i) => row(from + i));

describe("FIDE batch retry safety", () => {
  it("ECONNRESET with an empty code is transient on the server", () => {
    expect(isTransientStagingError(ECONNRESET)).toBe(true);
  });

  it("a genuine database error is not retried", async () => {
    let calls = 0;
    const res = await withStagingRetry(
      async () => {
        calls += 1;
        return { code: "23502", message: "null value", status: 400 };
      },
      { sleep: async () => {} },
    );
    expect(calls).toBe(1);
    expect(res.error?.code).toBe("23502");
  });

  it("server retries a 2,000-row batch after ECONNRESET and stages it once", async () => {
    const runId = await start();
    const ack = await serverAppend(runId, batch(1, 2000), { failUpserts: 2 });
    expect(ack.committedTotal).toBe(2000);
    expect(await n(`select rows_received as n from fide_import_runs`)).toBe(2000);
  });

  it("batch committed but response lost: browser retry yields no duplicates and no inflated count", async () => {
    const runId = await start();
    await serverAppend(runId, batch(1, 2000));
    let attempt = 0;
    const ack = await withClientBatchRetry(
      () => {
        attempt += 1;
        return serverAppend(runId, batch(2001, 2000), { loseResponse: attempt === 1 });
      },
      { sleep: async () => {} },
    );
    expect(attempt).toBe(2);
    expect(ack.committedTotal).toBe(4000);
    expect(await n(`select count(*) as n from fide_rating_list_staging`)).toBe(4000);
    expect(await n(`select rows_received as n from fide_import_runs`)).toBe(4000);
  });

  it("duplicate IDs inside and across batches count once", async () => {
    const runId = await start();
    await serverAppend(runId, [row(1), row(1), row(2)]);
    const ack = await serverAppend(runId, [row(2), row(3)]);
    expect(ack.committedTotal).toBe(3);
  });

  it("browser does not retry errors the server deliberately raised", async () => {
    let calls = 0;
    await expect(
      withClientBatchRetry(
        async () => {
          calls += 1;
          throw new Error("This import run is no longer active.");
        },
        { sleep: async () => {} },
      ),
    ).rejects.toThrow("no longer active");
    expect(calls).toBe(1);
  });

  it("browser retries are bounded at 4 attempts", async () => {
    let calls = 0;
    await expect(
      withClientBatchRetry(
        async () => {
          calls += 1;
          throw new TypeError("Failed to fetch");
        },
        { sleep: async () => {} },
      ),
    ).rejects.toThrow();
    expect(calls).toBe(4);
  });

  it("classifies transport failures as transient", () => {
    expect(isTransientClientBatchError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isTransientClientBatchError(new Error("write ECONNRESET"))).toBe(true);
    expect(isTransientClientBatchError(new Error("Import refused: quota"))).toBe(false);
  });

  it("an interrupted (failed) run cleans only its own staging rows", async () => {
    const a = await start();
    await serverAppend(a, batch(1, 10));
    await db.query(`select public.fide_fail_import($1, 'interrupted')`, [a]);
    expect(
      await n(`select count(*) as n from fide_rating_list_staging where run_id = '${a}'`),
    ).toBe(0);
    await expect(serverAppend(a, batch(20, 5))).rejects.toThrow();
  });

  it("uploads one batch at a time", () => {
    expect(FIDE_UPLOAD_CONCURRENCY).toBe(1);
  });
});
