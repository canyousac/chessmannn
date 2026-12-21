import { createFileRoute, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { Database, Upload } from "lucide-react";
import { toast } from "sonner";

import { AdminTabs } from "@/components/admin/AdminTabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getMyAcademyMembership } from "@/services/academy/academy.functions";
import { isAcademyAdmin } from "@/services/academy/academy-authorization";
import {
  abortFideImport,
  appendFideImportBatch,
  finalizeFideImport,
  getFideImportPreflight,
  getFideImportStatus,
  startFideImport,
} from "@/services/player-lookup/import.functions";
import { parseFideZip } from "@/lib/player-lookup/fide-zip";
import {
  FIDE_INTERNATIONAL_IMPORT_ENABLED,
  defaultListPeriod,
  formatMb,
  isImportScopeEnabled,
  isValidListPeriod,
  rowMatchesScope,
  validateFideZipFile,
  committedPercent,
  importReference,
  withClientBatchRetry,
  type FideImportProgressCounts,
  type FideImportScope,
  type FideImportSummary,
  type FideStorageEstimate,
} from "@/lib/player-lookup/fide-import";
import { toastError } from "@/lib/errors/toast";

export const Route = createFileRoute("/_authenticated/admin/fide")({
  head: () => ({
    meta: [
      { title: "FIDE Rating List — ChessManager" },
      {
        name: "description",
        content: "Academy admin: import the official FIDE rating list for player ID lookup.",
      },
      { property: "og:title", content: "FIDE Rating List — ChessManager" },
      {
        property: "og:description",
        content: "Academy admin: import the official FIDE rating list for player ID lookup.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // UI guard only — every server function independently enforces admin access.
  beforeLoad: async () => {
    const membership = await getMyAcademyMembership();
    if (!membership || membership.status !== "active" || !isAcademyAdmin(membership.role)) {
      throw redirect({ to: "/workspace/tournaments" });
    }
  },
  component: FideImportPage,
});

type Phase = "idle" | "running" | "done" | "failed";

interface Progress extends FideImportProgressCounts {
  bytesRead: number;
  rowsRejected: number;
  rowsFiltered: number;
}

const EMPTY_PROGRESS: Progress = {
  bytesRead: 0,
  parsed: 0,
  submitted: 0,
  committed: 0,
  duplicates: 0,
  rowsRejected: 0,
  rowsFiltered: 0,
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function FideImportPage() {
  const queryClient = useQueryClient();
  const statusFn = useServerFn(getFideImportStatus);
  const startFn = useServerFn(startFideImport);
  const appendFn = useServerFn(appendFideImportBatch);
  const finalizeFn = useServerFn(finalizeFideImport);
  const abortFn = useServerFn(abortFideImport);
  const preflightFn = useServerFn(getFideImportPreflight);

  const status = useQuery({ queryKey: ["admin", "fide-import"], queryFn: () => statusFn() });

  const [file, setFile] = useState<File | null>(null);
  const [period, setPeriod] = useState(defaultListPeriod());
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<Progress>(EMPTY_PROGRESS);
  const [showProgress, setShowProgress] = useState(false);
  const [summary, setSummary] = useState<FideImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef<string | null>(null);
  const [preflight, setPreflight] = useState<FideStorageEstimate | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);

  const [scope, setScope] = useState<FideImportScope>("IND");
  const [scan, setScan] = useState<{ matched: number; filtered: number; rejected: number } | null>(
    null,
  );

  function choose(next: File | null) {
    setFile(next);
    setPreflight(null);
    setScan(null);
    setError(null);
  }

  // Pass 1 (read-only): stream the ZIP, count players in scope, upload nothing.
  // Pass 2 only starts after the storage check on the real count passes.
  async function checkFile() {
    if (!file) return;
    const fileError = validateFideZipFile(file);
    if (fileError) {
      setError(fileError);
      return;
    }
    if (!isImportScopeEnabled(scope)) {
      setError("The full international list import is not enabled yet.");
      return;
    }
    setPreflightLoading(true);
    setPreflight(null);
    setScan(null);
    setError(null);
    try {
      let matched = 0;
      const parsed = await parseFideZip(
        file,
        async (rows) => {
          matched += rows.length;
        },
        { filter: (row) => rowMatchesScope(row, scope) },
      );
      setScan({ matched, filtered: parsed.rowsFiltered, rejected: parsed.rowsRejected });
      if (matched === 0) {
        setError("No players matched the selected scope in this file.");
        return;
      }
      setPreflight(await preflightFn({ data: { expectedRows: matched } }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Storage check failed.");
    } finally {
      setPreflightLoading(false);
    }
  }

  // Unknown storage never passes: Start stays disabled unless the check is "ok".
  const canStart = !!preflight && preflight.verdict === "ok" && isImportScopeEnabled(scope);

  const running = phase === "running";
  // Bar tracks server-confirmed rows, not bytes read; 100% only after activation.
  const percent = committedPercent(progress, preflight?.expectedRows ?? 0, phase === "done");

  async function runImport() {
    if (!file) {
      setError("Choose the FIDE rating list ZIP first.");
      return;
    }
    const fileError = validateFideZipFile(file);
    if (fileError) {
      setError(fileError);
      return;
    }
    if (!isValidListPeriod(period)) {
      setError("Enter a valid list date (YYYY-MM-DD), not in the future.");
      return;
    }

    setPhase("running");
    setError(null);
    setSummary(null);
    setProgress(EMPTY_PROGRESS);
    setShowProgress(true);
    let bytesRead = 0;
    let batchNo = 0;

    try {
      if (!preflight || !canStart) throw new Error("The storage check has not passed.");
      const { runId } = await startFn({
        data: {
          listPeriod: period,
          expectedRows: preflight.expectedRows,
          scope,
        },
      });
      runRef.current = runId;

      const parsed = await parseFideZip(
        file,
        async (rows) => {
          setProgress((prev) => ({
            ...prev,
            parsed: prev.parsed + rows.length,
            submitted: prev.submitted + rows.length,
          }));
          batchNo += 1;
          const thisBatch = batchNo;
          const ack = await withClientBatchRetry(
            () => appendFn({ data: { runId, rows, batchNo: thisBatch } }),
            {
              onRetry: (cause, attemptNo) =>
                console.warn("[fide-import] batch retry", {
                  ref: importReference(runId),
                  batchNo: thisBatch,
                  attemptNo,
                  cause: cause instanceof Error ? cause.message : String(cause),
                }),
            },
          );
          setProgress((prev) => ({
            ...prev,
            // Absolute server count: retries can never inflate it.
            committed: ack.committedTotal,
            duplicates: prev.duplicates + ack.duplicates,
          }));
        },
        {
          filter: (row) => rowMatchesScope(row, scope),
          onBytesRead: (n) => {
            bytesRead += n;
            setProgress((prev) => ({ ...prev, bytesRead }));
          },
        },
      );
      setProgress((prev) => ({
        ...prev,
        rowsRejected: parsed.rowsRejected,
        rowsFiltered: parsed.rowsFiltered,
      }));

      const result = await finalizeFn({ data: { runId, rowsRejected: parsed.rowsRejected } });
      runRef.current = null;
      setSummary(result);
      setPhase("done");
      if (result.verifiedById && result.verifiedByName) {
        toast.success("FIDE list imported and search verified.");
      } else {
        toast.warning("FIDE list imported, but the search verification did not pass.");
      }
      void queryClient.invalidateQueries({ queryKey: ["admin", "fide-import"] });
    } catch (cause) {
      let message = cause instanceof Error ? cause.message : "The import failed.";
      if (runRef.current && !message.includes("Import reference")) {
        message = `${message} Import reference ${importReference(runRef.current)}. The live list was not changed.`;
      }
      if (runRef.current) {
        await abortFn({ data: { runId: runRef.current, reason: message } }).catch(() => {});
        runRef.current = null;
      }
      setError(message);
      setPhase("failed");
      void queryClient.invalidateQueries({ queryKey: ["admin", "fide-import"] });
    }
  }

  async function abortRunning() {
    if (!runRef.current) return;
    try {
      await abortFn({
        data: { runId: runRef.current, reason: "Import aborted by the administrator." },
      });
      runRef.current = null;
      setPhase("failed");
      setError("Import aborted. The previous rating list is still active.");
      void queryClient.invalidateQueries({ queryKey: ["admin", "fide-import"] });
    } catch (cause) {
      toastError(cause as Error, "Could not abort the import");
    }
  }

  const info = status.data;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <AdminTabs />

      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Database className="h-5 w-5" aria-hidden="true" />
          FIDE rating list
        </h1>
        <p className="text-sm text-muted-foreground">
          Import the official FIDE combined rating list so player ID lookup can verify FIDE IDs and
          names. The current list keeps working until the new import finishes and passes validation.
        </p>
      </div>

      <section className="rounded-lg border bg-card p-4 text-sm">
        <h2 className="mb-2 font-medium">Current status</h2>
        {status.isLoading ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : (
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Players in the live list</dt>
              <dd className="text-lg font-semibold">{(info?.liveCount ?? 0).toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Last successful import</dt>
              <dd className="text-lg font-semibold">
                {info?.lastSuccess ? formatDate(info.lastSuccess.finishedAt) : "Never"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Rows imported</dt>
              <dd className="text-lg font-semibold">
                {info?.lastSuccess?.rowsImported?.toLocaleString() ?? "—"}
              </dd>
            </div>
          </dl>
        )}
        {info?.running ? (
          <p className="mt-2 text-sm text-muted-foreground">
            An import started at {formatDate(info.running.createdAt)} is still running (
            {info.running.rowsReceived.toLocaleString()} rows received).
          </p>
        ) : null}
      </section>

      <section className="space-y-4 rounded-lg border bg-card p-4">
        <h2 className="font-medium">New import</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="fide-zip">Rating list ZIP</Label>
            <Input
              id="fide-zip"
              type="file"
              accept=".zip,application/zip"
              disabled={running}
              onChange={(event) => void choose(event.target.files?.[0] ?? null)}
            />
            <p className="text-xs text-muted-foreground">
              Download “Combined list STD, BLZ, RPD — TXT” from
              ratings.fide.com/download_lists.phtml.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="fide-period">List effective date</Label>
            <Input
              id="fide-period"
              type="date"
              value={period}
              disabled={running}
              onChange={(event) => setPeriod(event.target.value)}
            />
          </div>
        </div>

        <fieldset className="space-y-2" disabled={running || preflightLoading}>
          <legend className="text-sm font-medium">Import mode</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="fide-scope"
              checked={scope === "IND"}
              onChange={() => {
                setScope("IND");
                setPreflight(null);
                setScan(null);
              }}
            />
            India only (federation IND)
          </label>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="radio"
              name="fide-scope"
              checked={scope === "ALL"}
              disabled={!FIDE_INTERNATIONAL_IMPORT_ENABLED}
              onChange={() => {
                setScope("ALL");
                setPreflight(null);
                setScan(null);
              }}
            />
            Full international list (not enabled yet — needs more database space)
          </label>
        </fieldset>

        <Button
          variant="outline"
          onClick={() => void checkFile()}
          disabled={running || preflightLoading || !file}
        >
          {preflightLoading ? "Reading file and checking space…" : "Check file and storage"}
        </Button>
        {preflight ? (
          <div
            role={preflight.verdict === "ok" ? "status" : "alert"}
            className={
              preflight.verdict === "ok"
                ? "space-y-1 rounded-md bg-muted p-3 text-sm"
                : "space-y-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
            }
          >
            <p className="font-medium">
              {preflight.verdict === "ok"
                ? "Storage check passed"
                : preflight.verdict === "over_quota"
                  ? "Not enough database space — import blocked"
                  : "Database space could not be measured"}
            </p>
            <ul className="list-inside list-disc">
              <li>
                Mode: {scope === "IND" ? "India only (federation IND)" : "Full international list"}
              </li>
              <li>List date: {period}</li>
              {scan ? (
                <li>
                  Players detected: {scan.matched.toLocaleString()} in scope ·{" "}
                  {scan.filtered.toLocaleString()} other federations skipped ·{" "}
                  {scan.rejected.toLocaleString()} malformed lines
                </li>
              ) : null}
              <li>
                Current database size:{" "}
                {preflight.currentBytes == null ? "unknown" : formatMb(preflight.currentBytes)}
              </li>
              <li>New list with indexes: about {formatMb(preflight.newLiveBytes)}</li>
              <li>Temporary staging: about {formatMb(preflight.stagingBytes)}</li>
              <li>
                Peak during activation:{" "}
                {preflight.peakBytes == null ? "unknown" : `about ${formatMb(preflight.peakBytes)}`}{" "}
                (safe limit {formatMb(preflight.safeLimitBytes)} of {formatMb(preflight.quotaBytes)}
                )
              </li>
            </ul>
            {preflight.verdict === "over_quota" ? (
              <p>Starting would risk making the database read-only. Nothing has been changed.</p>
            ) : null}
            {preflight.verdict === "unknown" ? (
              <p>
                Start is disabled until the database size can be measured. Apply the storage check
                migration, then check the file again.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <Button onClick={() => void runImport()} disabled={running || !file || !canStart}>
            <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
            {running ? "Importing…" : "Start import"}
          </Button>
          {running ? (
            <Button variant="outline" onClick={() => void abortRunning()}>
              Abort import
            </Button>
          ) : null}
        </div>

        {running || (showProgress && phase === "failed") ? (
          <div className="space-y-2" role="status" aria-live="polite">
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-all" style={{ width: `${percent}%` }} />
            </div>
            <p className="text-sm text-muted-foreground">
              Read {(progress.bytesRead / 1024 / 1024).toFixed(1)} MB ·{" "}
              {progress.parsed.toLocaleString()} players parsed ·{" "}
              {progress.submitted.toLocaleString()} sent · {progress.committed.toLocaleString()}{" "}
              confirmed saved
              {progress.duplicates > 0
                ? ` · ${progress.duplicates.toLocaleString()} repeated IDs merged`
                : ""}
              {preflight ? ` (of ${preflight.expectedRows.toLocaleString()} expected)` : ""}
            </p>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}{" "}
            {(info?.liveCount ?? 0) > 0
              ? "The previous rating list is still active."
              : "No rating list was active before, and none was activated."}
          </p>
        ) : null}

        {summary ? (
          <div className="space-y-1 rounded-md bg-muted p-3 text-sm">
            <p className="font-medium">Import complete</p>
            <ul className="list-inside list-disc text-muted-foreground">
              <li>{summary.imported.toLocaleString()} players imported</li>
              <li>{summary.duplicates.toLocaleString()} duplicate IDs collapsed</li>
              <li>{summary.rejected.toLocaleString()} malformed rows skipped</li>
              <li>
                {progress.rowsFiltered.toLocaleString()} players from other federations skipped
              </li>
              <li>List date: {summary.listPeriod}</li>
              <li>
                Search verification: {summary.verifiedById ? "ID search OK" : "ID search FAILED"} ·{" "}
                {summary.verifiedByName ? "name search OK" : "name search FAILED"}
              </li>
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}
