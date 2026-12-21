// Shared constants and pure decision helpers for the browser-driven FIDE
// rating list import. No I/O — safe to import from client and server code and
// to unit-test.

/** The official ZIP is ~43 MB; refuse anything far above that. */
export const FIDE_IMPORT_MAX_ZIP_BYTES = 80 * 1024 * 1024;
/** Decompressed TXT is ~318 MB; cap well above it to stop ZIP bombs. */
export const FIDE_IMPORT_MAX_TXT_BYTES = 400 * 1024 * 1024;
/** Rows per append call; ~250 KB of JSON per request. */
export const FIDE_IMPORT_BATCH_SIZE = 2000;
/** The real list has 400k+ players; far fewer staged rows means a bad file. */
export const FIDE_IMPORT_MIN_ROWS = 100_000;
/** Minimum plausible row count for an India-only list (guards against a bad file). */
export const FIDE_IMPORT_MIN_ROWS_INDIA = 10_000;

/** Import scope. "IND" = India-only (official federation code). */
export type FideImportScope = "IND" | "ALL";
export const FIDE_IMPORT_SCOPES: readonly FideImportScope[] = ["IND", "ALL"];
/** The full international list stays blocked until storage capacity is validated. */
export const FIDE_INTERNATIONAL_IMPORT_ENABLED = false;

export function isImportScopeEnabled(scope: FideImportScope): boolean {
  return scope === "IND" || FIDE_INTERNATIONAL_IMPORT_ENABLED;
}

export function minRowsForScope(scope: FideImportScope): number {
  return scope === "IND" ? FIDE_IMPORT_MIN_ROWS_INDIA : FIDE_IMPORT_MIN_ROWS;
}

/**
 * Keeps a parsed row for the scope using only the official Fed column.
 * Missing federation never counts as India.
 */
export function rowMatchesScope(
  row: { federation: string | null },
  scope: FideImportScope,
): boolean {
  if (scope === "ALL") return true;
  return (row.federation ?? "").trim().toUpperCase() === "IND";
}

/** Runs stuck 'running' longer than this are auto-failed on the next start. */
export const FIDE_IMPORT_STALE_HOURS = 2;

export interface FideImportSummary {
  imported: number;
  duplicates: number;
  rejected: number;
  listPeriod: string;
  finishedAt: string;
  /** Post-activation search verification through the public read path. */
  verifiedById: boolean;
  verifiedByName: boolean;
}

export interface FideImportRunInfo {
  id: string;
  status: "running" | "completed" | "failed";
  listPeriod: string;
  rowsReceived: number;
  rowsImported: number | null;
  rowsRejected: number | null;
  rowsDuplicates: number | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface FideImportStatus {
  liveCount: number;
  lastSuccess: FideImportRunInfo | null;
  running: FideImportRunInfo | null;
}

/** Returns an error message, or null when the picked file is acceptable. */
export function validateFideZipFile(file: { name: string; size: number }): string | null {
  if (!file.name.toLowerCase().endsWith(".zip")) {
    return "Please choose the FIDE rating list ZIP file (for example players_list.zip).";
  }
  if (file.size <= 0) return "The chosen file is empty.";
  if (file.size > FIDE_IMPORT_MAX_ZIP_BYTES) {
    return `The file is ${(file.size / 1024 / 1024).toFixed(1)} MB; the FIDE list ZIP should be under ${FIDE_IMPORT_MAX_ZIP_BYTES / 1024 / 1024} MB.`;
  }
  return null;
}

/** YYYY-MM-DD, a real calendar date, not in the future. */
export function isValidListPeriod(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (
    date.getUTCFullYear() !== Number(m[1]) ||
    date.getUTCMonth() !== Number(m[2]) - 1 ||
    date.getUTCDate() !== Number(m[3])
  ) {
    return false;
  }
  return date.getTime() <= Date.now() + 24 * 60 * 60 * 1000;
}

/**
 * Client-side mirror of the activation guard in fide_activate_import(), so the
 * UI can explain a refusal without a round trip. Returns an error message, or
 * null when activation is allowed.
 */
export function canActivateImport(
  liveCount: number,
  stagingCount: number,
  minRows: number = FIDE_IMPORT_MIN_ROWS,
): string | null {
  if (stagingCount < minRows) {
    return `Only ${stagingCount.toLocaleString()} rows were staged (minimum ${minRows.toLocaleString()}); the live list was kept.`;
  }
  if (liveCount > 0 && stagingCount < Math.floor((liveCount * 4) / 5)) {
    return `The new list has ${stagingCount.toLocaleString()} rows versus ${liveCount.toLocaleString()} live rows (more than 20% shrink); the live list was kept.`;
  }
  return null;
}

/** First day of the current month — FIDE publishes monthly lists. */
export function defaultListPeriod(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
}

// ---------------------------------------------------------------------------
// Storage preflight
//
// Per-row costs were measured on PostgreSQL 15 with 2,000,000 rows shaped like
// the FIDE list, using the exact schema:
//   live (heap + PK + trgm GIN) ~171 B/row  (327 MB at 2M rows)
// Batches build fide_rating_list_next with the same live layout (migration
// 20261103000000), so the staging area costs the same as the live list. During
// activation the old live table and the new one both exist until COMMIT, so
// staging + live is the peak. Values below add a 15% margin.
// ---------------------------------------------------------------------------

const MB = 1024 * 1024;
/** Supabase Free database-size quota; past this the project goes read-only. */
export const DB_QUOTA_BYTES = 500 * MB;
/** Never plan to go above this share of the quota (headroom for normal app writes). */
export const DB_SAFETY_RATIO = 0.9;
export const STAGING_BYTES_PER_ROW = Math.ceil(171 * 1.15);
export const LIVE_BYTES_PER_ROW = Math.ceil(171 * 1.15);
/** One TXT line of the combined list is ~163 bytes. */
export const FIDE_TXT_BYTES_PER_ROW = 160;
/** Fallback when the ZIP does not declare its uncompressed size (318/43). */
export const FIDE_ZIP_EXPANSION_RATIO = 7.6;

export function safeLimitBytes(quotaBytes: number = DB_QUOTA_BYTES): number {
  return Math.floor(quotaBytes * DB_SAFETY_RATIO);
}

/** Conservative player count for a list, from its TXT (preferred) or ZIP size. */
export function estimateFideRows(sizes: { txtBytes?: number | null; zipBytes: number }): number {
  const txt =
    sizes.txtBytes && sizes.txtBytes > 0
      ? sizes.txtBytes
      : sizes.zipBytes * FIDE_ZIP_EXPANSION_RATIO;
  return Math.ceil(txt / FIDE_TXT_BYTES_PER_ROW);
}

export interface FideStorageReport {
  databaseBytes: number;
  liveBytes: number;
  stagingBytes: number;
  liveRows: number;
}

export type FideStorageVerdict = "ok" | "over_quota" | "unknown";

export interface FideStorageEstimate {
  verdict: FideStorageVerdict;
  expectedRows: number;
  quotaBytes: number;
  safeLimitBytes: number;
  /** null when the database size could not be measured. */
  currentBytes: number | null;
  stagingBytes: number;
  newLiveBytes: number;
  peakBytes: number | null;
  afterBytes: number | null;
}

/**
 * Projects database size through staging and atomic activation. `report` null
 * means the size could not be measured, which yields verdict "unknown".
 */
export function estimateFideImportStorage(
  report: FideStorageReport | null,
  expectedRows: number,
  quotaBytes: number = DB_QUOTA_BYTES,
): FideStorageEstimate {
  const stagingBytes = expectedRows * STAGING_BYTES_PER_ROW;
  const newLiveBytes = expectedRows * LIVE_BYTES_PER_ROW;
  const limit = safeLimitBytes(quotaBytes);
  if (!report || !Number.isFinite(report.databaseBytes) || report.databaseBytes <= 0) {
    return {
      verdict: "unknown",
      expectedRows,
      quotaBytes,
      safeLimitBytes: limit,
      currentBytes: null,
      stagingBytes,
      newLiveBytes,
      peakBytes: null,
      afterBytes: null,
    };
  }
  // Existing staging space is not assumed to be returned to the OS.
  const peakBytes = report.databaseBytes + stagingBytes + newLiveBytes;
  // After commit the old list is freed; deleted staging space may linger until vacuum.
  const afterBytes = report.databaseBytes - report.liveBytes + newLiveBytes + stagingBytes;
  return {
    verdict: peakBytes <= limit ? "ok" : "over_quota",
    expectedRows,
    quotaBytes,
    safeLimitBytes: limit,
    currentBytes: report.databaseBytes,
    stagingBytes,
    newLiveBytes,
    peakBytes,
    afterBytes,
  };
}

/** Activation guard using the real staged row count and current size. */
export function canActivateWithinQuota(
  databaseBytes: number,
  stagedRows: number,
  quotaBytes: number = DB_QUOTA_BYTES,
): string | null {
  const peak = databaseBytes + stagedRows * LIVE_BYTES_PER_ROW;
  if (peak > safeLimitBytes(quotaBytes)) {
    return `Activating ${stagedRows.toLocaleString()} rows would need about ${formatMb(peak)} of database space, above the safe limit of ${formatMb(safeLimitBytes(quotaBytes))}; the live list was kept.`;
  }
  return null;
}

export function formatMb(bytes: number): string {
  return `${(bytes / MB).toFixed(0)} MB`;
}

/**
 * Reads the uncompressed size of the first .txt entry from a ZIP's central
 * directory (End Of Central Directory record), without inflating anything.
 * Returns null when it cannot be determined.
 */
export async function readZipTxtSize(file: Blob): Promise<number | null> {
  try {
    const tailLen = Math.min(file.size, 66 * 1024);
    const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) return null;
    const cdSize = tail.getUint32(eocd + 12, true);
    const cdOffset = tail.getUint32(eocd + 16, true);
    const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
    let p = 0;
    while (p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50) {
      const uncompressed = cd.getUint32(p + 24, true);
      const nameLen = cd.getUint16(p + 28, true);
      const extraLen = cd.getUint16(p + 30, true);
      const commentLen = cd.getUint16(p + 32, true);
      const name = new TextDecoder().decode(
        new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen),
      );
      if (name.toLowerCase().endsWith(".txt") && uncompressed > 0 && uncompressed !== 0xffffffff) {
        return uncompressed;
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * User-safe reason for a failed fide_start_import call, from the Postgres /
 * PostgREST error code. Never includes raw database details.
 */
export function startImportFailureMessage(code: string | undefined): {
  message: string;
  status: number;
} {
  switch (code) {
    case "23505":
      return {
        message: "Another FIDE import is already running. Wait for it to finish.",
        status: 409,
      };
    case "21000":
      return {
        message:
          "The database refused to prepare the import (the start function needs the fix in migration 20261102000000_fide_start_import_safeupdate.sql). Nothing was changed.",
        status: 500,
      };
    case "PGRST202":
    case "42883":
      return {
        message:
          "The FIDE import database functions are missing. Apply the FIDE import migrations. Nothing was changed.",
        status: 500,
      };
    case "23503":
      return {
        message: "Your account could not be linked to the import run. Sign in again.",
        status: 401,
      };
    default:
      return {
        message: `Could not start the import (database code ${code ?? "unknown"}). Nothing was changed.`,
        status: 500,
      };
  }
}

// ---------------------------------------------------------------------------
// Batch staging
// ---------------------------------------------------------------------------

/**
 * Collapses repeated FIDE IDs inside ONE batch (last occurrence wins, matching
 * the cross-batch upsert). PostgreSQL rejects an INSERT … ON CONFLICT DO UPDATE
 * touching the same key twice in one statement (code 21000).
 */
export function dedupeFideBatch<T extends { fide_id: number }>(
  rows: readonly T[],
): { rows: T[]; duplicates: number } {
  const byId = new Map<number, T>();
  for (const row of rows) {
    byId.delete(row.fide_id);
    byId.set(row.fide_id, row);
  }
  return { rows: [...byId.values()], duplicates: rows.length - byId.size };
}

/** Short, user-safe reference for an import run (first UUID segment). */
export function importReference(runId: string): string {
  return runId.split("-")[0] ?? runId;
}

/** What the Supabase client returned for a failed staging write. */
export interface StagingErrorInfo {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
  /** HTTP status; 0 when no response arrived (network failure / abort). */
  status?: number | null;
}

/**
 * True when the write never got a PostgreSQL answer: postgrest-js reports
 * code "" for network failures/aborts (status 0) and for non-JSON gateway
 * bodies (e.g. 502/503/504/520 HTML). Real SQL errors always carry a code.
 */
export function isTransientStagingError(err: StagingErrorInfo): boolean {
  if (err.code) return err.code === "57014" || err.code === "40001" || err.code === "40P01";
  const status = err.status ?? 0;
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/** Attempts (including the first) for one staging write. The upsert is idempotent. */
export const FIDE_STAGING_ATTEMPTS = 4;
export const FIDE_STAGING_RETRY_DELAYS_MS = [500, 1500, 4000];

/**
 * Runs `attempt` until it succeeds, a non-transient error occurs, or attempts
 * run out. Safe only for idempotent writes (upsert on run_id,fide_id).
 */
export async function withStagingRetry(
  attempt: () => Promise<StagingErrorInfo | null>,
  options: {
    attempts?: number;
    delaysMs?: number[];
    sleep?: (ms: number) => Promise<void>;
    onRetry?: (err: StagingErrorInfo, attemptNo: number) => void;
  } = {},
): Promise<{ error: StagingErrorInfo | null; attempts: number }> {
  const attempts = options.attempts ?? FIDE_STAGING_ATTEMPTS;
  const delays = options.delaysMs ?? FIDE_STAGING_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let last: StagingErrorInfo | null = null;
  for (let i = 1; i <= attempts; i += 1) {
    last = await attempt();
    if (!last) return { error: null, attempts: i };
    if (!isTransientStagingError(last) || i === attempts) return { error: last, attempts: i };
    options.onRetry?.(last, i);
    await sleep(delays[Math.min(i - 1, delays.length - 1)] ?? 1000);
  }
  return { error: last, attempts };
}

/** Admin-only diagnostic stored on the run row (no secrets, bounded length). */
export function stagingDiagnostic(err: StagingErrorInfo, attempts: number): string {
  const code = err.code ? err.code : "none";
  const status = err.status ?? 0;
  const msg = (err.message ?? "").replace(/\s+/g, " ").slice(0, 160);
  return `[code=${code} status=${status} attempts=${attempts}] ${msg}`;
}

/** User-safe explanation for a failed staging write; full detail stays in server logs. */
export function stagingFailureMessage(err: StagingErrorInfo, runId: string): string {
  const ref = `Import reference ${importReference(runId)}.`;
  const next = "Staged rows for this run were discarded and the live list was not changed.";
  if (!err.code) {
    const status = err.status ?? 0;
    const how =
      status === 0
        ? "the connection to the database failed"
        : `the database gateway answered HTTP ${status} without a database error`;
    return `Could not save a batch of players: ${how}, even after retries. ${next} Try again later. ${ref}`;
  }
  switch (err.code) {
    case "21000":
      return `A batch repeated the same FIDE ID and the database refused it. ${next} ${ref}`;
    case "57014":
      return `The database timed out while saving a batch. ${next} Try again later. ${ref}`;
    default:
      return `Could not save a batch of players (database code ${err.code}). ${next} ${ref}`;
  }
}

/** Progress states for the import UI; only `committed` is server-confirmed. */
export interface FideImportProgressCounts {
  parsed: number;
  submitted: number;
  committed: number;
  duplicates: number;
}

/** Percent of expected rows the server confirmed; never 100 before activation. */
export function committedPercent(
  counts: Pick<FideImportProgressCounts, "committed" | "duplicates">,
  expectedRows: number,
  finalized: boolean,
): number {
  if (finalized) return 100;
  if (expectedRows <= 0) return 0;
  const pct = ((counts.committed + counts.duplicates) / expectedRows) * 100;
  return Math.min(99, Math.max(0, pct));
}

/**
 * Concurrent batch uploads per import. Kept at 1: every batch is awaited
 * before the next is parsed, which bounds memory, keeps the server-confirmed
 * count monotonic and avoids hammering the database during a long import.
 */
export const FIDE_UPLOAD_CONCURRENCY = 1;

/** Attempts (including the first) for one browser → server batch call. */
export const FIDE_CLIENT_BATCH_ATTEMPTS = 4;
export const FIDE_CLIENT_BATCH_RETRY_DELAYS_MS = [1000, 3000, 8000];

/**
 * True when the browser never got the server's answer for a batch call
 * (network drop, aborted request, gateway HTML instead of the RPC payload).
 * The batch may or may not have committed; retrying is safe because the
 * staging upsert is keyed on (run_id, fide_id) and the confirmed count is
 * recomputed from staging, never incremented.
 * Errors the server deliberately raised (run inactive, scope, quota, a real
 * database code) carry a message from our own handler and are NOT retried.
 */
export function isTransientClientBatchError(cause: unknown): boolean {
  if (!(cause instanceof Error)) return false;
  if (cause.name === "AbortError" || cause.name === "TimeoutError") return true;
  const msg = cause.message.toLowerCase();
  if (cause instanceof TypeError) {
    return /failed to fetch|fetch failed|networkerror|load failed|network request failed/.test(msg);
  }
  return /^(bad gateway|service unavailable|gateway time-?out)$|econnreset|socket hang up|unexpected end of json/.test(
    msg,
  );
}

/** Retries one browser batch call on transient transport failures only. */
export async function withClientBatchRetry<T>(
  call: () => Promise<T>,
  options: {
    attempts?: number;
    delaysMs?: number[];
    sleep?: (ms: number) => Promise<void>;
    onRetry?: (cause: unknown, attemptNo: number) => void;
  } = {},
): Promise<T> {
  const attempts = options.attempts ?? FIDE_CLIENT_BATCH_ATTEMPTS;
  const delays = options.delaysMs ?? FIDE_CLIENT_BATCH_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  for (let i = 1; ; i += 1) {
    try {
      return await call();
    } catch (cause) {
      if (i >= attempts || !isTransientClientBatchError(cause)) throw cause;
      options.onRetry?.(cause, i);
      await sleep(delays[Math.min(i - 1, delays.length - 1)] ?? 1000);
    }
  }
}
