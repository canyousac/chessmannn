// Server functions for the browser-driven FIDE rating list import.
//
// Every function requires a signed-in academy admin (assertAcademyAdmin via
// the caller's own RLS client); only then is the service-role client loaded
// for the privileged staging/live-table work. The browser never sees the
// service-role key and never writes the rating tables directly.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertAcademyAdmin } from "@/services/academy/academy.functions";
import { serverError } from "@/lib/server-error";
import {
  FIDE_IMPORT_BATCH_SIZE,
  FIDE_IMPORT_SCOPES,
  canActivateWithinQuota,
  dedupeFideBatch,
  importReference,
  stagingDiagnostic,
  stagingFailureMessage,
  withStagingRetry,
  isImportScopeEnabled,
  minRowsForScope,
  rowMatchesScope,
  type FideImportScope,
  estimateFideImportStorage,
  formatMb,
  isValidListPeriod,
  safeLimitBytes,
  startImportFailureMessage,
  type FideImportRunInfo,
  type FideImportStatus,
  type FideImportSummary,
  type FideStorageEstimate,
  type FideStorageReport,
} from "@/lib/player-lookup/fide-import";

const expectedRowsSchema = z.number().int().positive().max(10_000_000);
const scopeSchema = z.enum(FIDE_IMPORT_SCOPES as [FideImportScope, ...FideImportScope[]]);

type AdminClient = ReturnType<
  typeof import("@/integrations/supabase/client.server").getSupabaseAdmin
>;

function startImportError(code: string | undefined) {
  const { message, status } = startImportFailureMessage(code);
  return serverError(message, status);
}

/** Measured database/FIDE sizes, or null when they cannot be read. */
async function loadStorageReport(admin: AdminClient): Promise<FideStorageReport | null> {
  const { data, error } = await admin.rpc("fide_storage_report");
  if (error || !data) return null;
  const r = data as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : Number(v));
  const report = {
    databaseBytes: num(r["database_bytes"]),
    liveBytes: num(r["live_bytes"]),
    stagingBytes: num(r["staging_bytes"]),
    liveRows: num(r["live_rows"]),
  };
  return Object.values(report).every(Number.isFinite) ? report : null;
}

/** Storage preflight shown before an import may start. */
export const getFideImportPreflight = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ expectedRows: expectedRowsSchema }).parse(data))
  .handler(async ({ data, context }): Promise<FideStorageEstimate> => {
    await assertAcademyAdmin(context);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    return estimateFideImportStorage(
      await loadStorageReport(getSupabaseAdmin()),
      data.expectedRows,
    );
  });

const listPeriodSchema = z
  .string()
  .refine(isValidListPeriod, "List period must be a real YYYY-MM-DD date, not in the future.");

const rowSchema = z.object({
  fide_id: z.number().int().positive(),
  name: z.string().min(1).max(200),
  federation: z.string().max(8).nullable(),
  sex: z.string().max(4).nullable(),
  title: z.string().max(8).nullable(),
  std_rating: z.number().int().nullable(),
  rapid_rating: z.number().int().nullable(),
  blitz_rating: z.number().int().nullable(),
  birth_year: z.number().int().nullable(),
});

const batchSchema = z.object({
  runId: z.string().uuid(),
  rows: z.array(rowSchema).min(1).max(FIDE_IMPORT_BATCH_SIZE),
  /** 1-based batch number, for diagnostics only. */
  batchNo: z.number().int().min(1).optional(),
});

const finalizeSchema = z.object({
  runId: z.string().uuid(),
  rowsRejected: z.number().int().min(0),
});

const abortSchema = z.object({
  runId: z.string().uuid(),
  reason: z.string().max(300).optional(),
});

interface RunRow {
  id: string;
  status: "running" | "completed" | "failed";
  list_period: string;
  rows_received: number;
  rows_imported: number | null;
  rows_rejected: number | null;
  rows_duplicates: number | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  started_by: string;
}

function mapRun(row: RunRow): FideImportRunInfo {
  return {
    id: row.id,
    status: row.status,
    listPeriod: row.list_period,
    rowsReceived: row.rows_received,
    rowsImported: row.rows_imported,
    rowsRejected: row.rows_rejected,
    rowsDuplicates: row.rows_duplicates,
    error: row.error,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

const RUN_COLUMNS =
  "id, status, list_period, rows_received, rows_imported, rows_rejected, rows_duplicates, error, created_at, finished_at, started_by";

/** Live list size + last successful import + any run in progress. */
export const getFideImportStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<FideImportStatus> => {
    await assertAcademyAdmin(context);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();

    const { count, error: countError } = await admin
      .from("fide_rating_list")
      .select("fide_id", { count: "exact", head: true });
    if (countError) throw serverError("Could not read the rating list status.", 500);

    const { data: runs, error: runsError } = await admin
      .from("fide_import_runs")
      .select(RUN_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(20);
    if (runsError) throw serverError("Could not read import history.", 500);

    const rows = (runs ?? []) as unknown as RunRow[];
    const lastSuccess = rows.find((r) => r.status === "completed") ?? null;
    const running = rows.find((r) => r.status === "running") ?? null;
    return {
      liveCount: count ?? 0,
      lastSuccess: lastSuccess ? mapRun(lastSuccess) : null,
      running: running ? mapRun(running) : null,
    };
  });

/** Opens a new import run; fails cleanly while another run is active. */
export const startFideImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        listPeriod: listPeriodSchema,
        expectedRows: expectedRowsSchema,
        scope: scopeSchema,
      })
      .parse(data),
  )
  .handler(async ({ data, context }): Promise<{ runId: string }> => {
    await assertAcademyAdmin(context);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();

    if (!isImportScopeEnabled(data.scope)) {
      throw serverError("The full international list import is not enabled yet.", 403);
    }

    // Server-enforced storage preflight (the UI shows the same estimate).
    const estimate = estimateFideImportStorage(await loadStorageReport(admin), data.expectedRows);
    if (estimate.verdict === "over_quota") {
      throw serverError(
        `Import refused: it would need about ${formatMb(estimate.peakBytes ?? 0)} at peak, above the safe limit of ${formatMb(estimate.safeLimitBytes)}. Nothing was changed.`,
        507,
      );
    }
    if (estimate.verdict === "unknown") {
      throw serverError(
        "Import refused: the database size could not be measured, so the storage check cannot pass. Nothing was changed.",
        428,
      );
    }

    const { data: runId, error } = await admin.rpc("fide_start_import", {
      p_list_period: data.listPeriod,
      p_started_by: context.userId,
    });
    if (error) {
      // Log the database code server-side only; show a user-safe reason.
      console.error("[fide-import] fide_start_import failed:", error.code, error.message);
      throw startImportError(error.code);
    }
    const { error: scopeError } = await admin
      .from("fide_import_runs")
      .update({ scope: data.scope })
      .eq("id", runId as string);
    if (scopeError) {
      await admin.rpc("fide_fail_import", {
        p_run_id: runId as string,
        p_error: "Could not record the import scope (is the scope migration applied?).",
      });
      throw serverError(
        "Could not record the import scope. Apply the FIDE import scope migration first.",
        500,
      );
    }
    return { runId: runId as string };
  });

/** Appends one parsed batch to the run's staging rows. */
export const appendFideImportBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => batchSchema.parse(data))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ accepted: number; duplicates: number; committedTotal: number }> => {
      await assertAcademyAdmin(context);
      const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = getSupabaseAdmin();

      // Only the admin who started the run may append to it, and only while it
      // is running (fide_note_progress re-checks the status atomically).
      const { data: run, error: runError } = await admin
        .from("fide_import_runs")
        .select("id, status, started_by, scope, list_period")
        .eq("id", data.runId)
        .maybeSingle();
      if (runError) throw serverError("Could not read the import run.", 500);
      const runRow = run as {
        id: string;
        status: string;
        started_by: string;
        scope: FideImportScope;
        list_period: string;
      } | null;
      if (!runRow || runRow.status !== "running" || runRow.started_by !== context.userId) {
        throw serverError("This import run is no longer active.", 409);
      }

      // Defence in depth: the browser filters before upload; refuse anything else.
      if (data.rows.some((row) => !rowMatchesScope(row, runRow.scope))) {
        const message = "A batch contained players outside the import scope; import stopped.";
        await admin.rpc("fide_fail_import", { p_run_id: data.runId, p_error: message });
        throw serverError(message, 422);
      }

      // Repeated IDs inside one statement make the upsert fail with 21000.
      const unique = dedupeFideBatch(data.rows);
      // Batches build the next live list directly (index included), so the
      // heavy work is spread over many small statements and the final
      // activation swap is metadata-only (see migration 20261103000000).
      const payload = unique.rows.map((row) => ({ ...row, list_period: runRow.list_period }));
      const firstId = unique.rows[0]?.fide_id ?? null;
      const lastId = unique.rows[unique.rows.length - 1]?.fide_id ?? null;
      // The upsert is idempotent, so a write that got no database answer
      // (network failure / gateway 5xx) is retried before failing the run.
      const staged = await withStagingRetry(
        async () => {
          const res = await admin
            .from("fide_rating_list_next")
            .upsert(payload, { onConflict: "fide_id" });
          return res.error
            ? {
                code: res.error.code,
                message: res.error.message,
                details: res.error.details,
                hint: res.error.hint,
                status: res.status,
              }
            : null;
        },
        {
          onRetry: (err, attemptNo) =>
            console.warn(
              "[fide-import] staging retry",
              JSON.stringify({
                ref: importReference(data.runId),
                runId: data.runId,
                batchNo: data.batchNo ?? null,
                attemptNo,
                code: err.code,
                status: err.status,
                message: err.message,
              }),
            ),
        },
      );
      if (staged.error) {
        // Full detail (including postgrest-js network cause in `details`) stays in server logs.
        console.error(
          "[fide-import] staging upsert failed",
          JSON.stringify({
            ref: importReference(data.runId),
            runId: data.runId,
            batchNo: data.batchNo ?? null,
            rows: data.rows.length,
            uniqueRows: unique.rows.length,
            firstFideId: firstId,
            lastFideId: lastId,
            attempts: staged.attempts,
            ...staged.error,
          }),
        );
        const message = stagingFailureMessage(staged.error, data.runId);
        // Admin-only run row keeps the raw code/status for later investigation.
        await admin.rpc("fide_fail_import", {
          p_run_id: data.runId,
          p_error: `${message} ${stagingDiagnostic(staged.error, staged.attempts)}`,
        });
        throw serverError(message, 502);
      }

      // Mid-import quota guard: stop staging (and free it) before the database
      // reaches the safe limit. The live list is never touched here.
      const report = await loadStorageReport(admin);
      if (report && report.databaseBytes > safeLimitBytes()) {
        const message = `Database reached ${formatMb(report.databaseBytes)} (safe limit ${formatMb(safeLimitBytes())}); import stopped to avoid the storage quota.`;
        await admin.rpc("fide_fail_import", { p_run_id: data.runId, p_error: message });
        throw serverError(message, 507);
      }

      // Server-confirmed progress is the exact number of distinct staged IDs
      // for this run, never an increment: a retried batch (whose first attempt
      // committed but whose response was lost) cannot inflate it.
      const { count: stagedCount, error: countError } = await admin
        .from("fide_rating_list_next")
        .select("fide_id", { count: "exact", head: true });
      if (countError || stagedCount == null) {
        console.error(
          "[fide-import] staging count failed",
          JSON.stringify({
            ref: importReference(data.runId),
            runId: data.runId,
            batchNo: data.batchNo ?? null,
            code: countError?.code ?? null,
            message: countError?.message ?? null,
          }),
        );
        throw serverError(
          `Could not confirm the saved row count. Import reference ${importReference(data.runId)}.`,
          502,
        );
      }
      const { data: updated, error: progressError } = await admin
        .from("fide_import_runs")
        .update({ rows_received: stagedCount })
        .eq("id", data.runId)
        .eq("status", "running")
        .select("id");
      if (progressError || !updated || updated.length === 0) {
        throw serverError("This import run is no longer active.", 409);
      }
      return {
        accepted: unique.rows.length,
        duplicates: unique.duplicates,
        committedTotal: stagedCount,
      };
    },
  );

/**
 * Validates and activates the staged list atomically, then proves the public
 * search path works by re-reading one imported player through the caller's own
 * RLS-scoped client (exact ID and name search).
 */
export const finalizeFideImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => finalizeSchema.parse(data))
  .handler(async ({ data, context }): Promise<FideImportSummary> => {
    await assertAcademyAdmin(context);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();

    // Quota guard right before the atomic swap: the new live table is written
    // while staging and the old list still exist. Refuse (and drop staging)
    // rather than risk turning the project read-only.
    const report = await loadStorageReport(admin);
    if (report) {
      const { data: runInfo } = await admin
        .from("fide_import_runs")
        .select("rows_received")
        .eq("id", data.runId)
        .maybeSingle();
      const staged = (runInfo as { rows_received: number } | null)?.rows_received ?? 0;
      const quotaError = canActivateWithinQuota(report.databaseBytes, staged);
      if (quotaError) {
        await admin.rpc("fide_fail_import", { p_run_id: data.runId, p_error: quotaError });
        throw serverError(quotaError, 507);
      }
    }

    const { data: scopeRow } = await admin
      .from("fide_import_runs")
      .select("scope")
      .eq("id", data.runId)
      .maybeSingle();
    const runScope = ((scopeRow as { scope?: FideImportScope } | null)?.scope ??
      "ALL") as FideImportScope;

    const { data: result, error } = await admin.rpc("fide_activate_import", {
      p_run_id: data.runId,
      p_min_rows: minRowsForScope(runScope),
    });
    if (error) {
      // The activation function refused (too few rows / shrink guard) or the
      // run was not running; either way the live table is untouched.
      await admin.rpc("fide_fail_import", { p_run_id: data.runId, p_error: error.message });
      throw serverError(error.message, 409);
    }
    const activated = result as { imported: number; duplicates: number };

    await admin
      .from("fide_import_runs")
      .update({ rows_rejected: data.rowsRejected })
      .eq("id", data.runId);

    // Post-activation verification: sample one imported row, then find it
    // again through the same RLS-visible read path the lookup UI uses.
    const { data: sample } = await admin
      .from("fide_rating_list")
      .select("fide_id, name")
      .limit(1)
      .maybeSingle();
    let verifiedById = false;
    let verifiedByName = false;
    const sampleRow = sample as { fide_id: number; name: string } | null;
    if (sampleRow) {
      const byId = await context.supabase
        .from("fide_rating_list")
        .select("fide_id")
        .eq("fide_id", sampleRow.fide_id)
        .limit(1);
      verifiedById = !byId.error && (byId.data?.length ?? 0) === 1;
      const token = sampleRow.name.split(/[\s,]+/).find((part) => part.length >= 3);
      if (token) {
        const byName = await context.supabase
          .from("fide_rating_list")
          .select("fide_id")
          .ilike("name", `%${token.replace(/[%_\\]/g, "")}%`)
          .limit(1);
        verifiedByName = !byName.error && (byName.data?.length ?? 0) > 0;
      }
    }

    const { data: runRow } = await admin
      .from("fide_import_runs")
      .select("list_period, finished_at")
      .eq("id", data.runId)
      .maybeSingle();
    const run = runRow as { list_period: string; finished_at: string | null } | null;

    return {
      imported: activated.imported,
      duplicates: activated.duplicates,
      rejected: data.rowsRejected,
      listPeriod: run?.list_period ?? "",
      finishedAt: run?.finished_at ?? new Date().toISOString(),
      verifiedById,
      verifiedByName,
    };
  });

/** Aborts a running import; staged rows are dropped, the live list is kept. */
export const abortFideImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => abortSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ aborted: boolean }> => {
    await assertAcademyAdmin(context);
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const { error } = await admin.rpc("fide_fail_import", {
      p_run_id: data.runId,
      p_error: data.reason ?? "Import aborted by the administrator.",
    });
    if (error) throw serverError("Could not abort the import.", 500);
    return { aborted: true };
  });
