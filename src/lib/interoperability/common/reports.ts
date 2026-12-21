/**
 * Report plumbing shared by every provider so import/export/validation
 * reports have one shape regardless of format.
 */

import type {
  CanonicalTournament,
  ExportReport,
  ImportReport,
  InteropCounts,
  InteropFile,
  InteropFormat,
  InteropIssue,
  ValidationReport,
} from "./types";

export function issue(
  severity: InteropIssue["severity"],
  code: string,
  message: string,
  extra: Omit<InteropIssue, "severity" | "code" | "message"> = {},
): InteropIssue {
  return { severity, code, message, ...extra };
}

export const error = (
  code: string,
  message: string,
  extra?: Omit<InteropIssue, "severity" | "code" | "message">,
) => issue("error", code, message, extra);
export const warning = (
  code: string,
  message: string,
  extra?: Omit<InteropIssue, "severity" | "code" | "message">,
) => issue("warning", code, message, extra);
export const info = (
  code: string,
  message: string,
  extra?: Omit<InteropIssue, "severity" | "code" | "message">,
) => issue("info", code, message, extra);

export function countIssues(issues: readonly InteropIssue[]) {
  let errorCount = 0;
  let warningCount = 0;
  for (const i of issues) {
    if (i.severity === "error") errorCount += 1;
    else if (i.severity === "warning") warningCount += 1;
  }
  return { errorCount, warningCount };
}

export function countEntities(document: CanonicalTournament): InteropCounts {
  let games = 0;
  let results = 0;
  let byes = 0;
  for (const round of document.rounds) {
    for (const game of round.games) {
      games += 1;
      if (game.is_bye) byes += 1;
      if (game.result_code !== null) results += 1;
    }
  }
  return { players: document.players.length, rounds: document.rounds.length, games, results, byes };
}

/** Issues are sorted so reports read top-to-bottom like the source file. */
export function sortIssues(issues: readonly InteropIssue[]): InteropIssue[] {
  const weight = { error: 0, warning: 1, info: 2 } as const;
  return [...issues].sort(
    (a, b) =>
      weight[a.severity] - weight[b.severity] ||
      (a.line ?? 0) - (b.line ?? 0) ||
      a.code.localeCompare(b.code),
  );
}

export function validationReport(
  format: InteropFormat,
  issues: readonly InteropIssue[],
  counts: InteropCounts | null = null,
): ValidationReport {
  const sorted = sortIssues(issues);
  const { errorCount, warningCount } = countIssues(sorted);
  return { format, ok: errorCount === 0, issues: sorted, errorCount, warningCount, counts };
}

export function importReport(
  format: InteropFormat,
  issues: readonly InteropIssue[],
  sourceBytes: number,
  counts: InteropCounts | null = null,
): ImportReport {
  return { ...validationReport(format, issues, counts), sourceBytes };
}

export function exportReport(
  format: InteropFormat,
  issues: readonly InteropIssue[],
  counts: InteropCounts,
  files: readonly InteropFile[],
): ExportReport {
  const sorted = sortIssues(issues);
  const { errorCount, warningCount } = countIssues(sorted);
  return {
    format,
    ok: errorCount === 0,
    issues: sorted,
    errorCount,
    warningCount,
    counts,
    files: files.map((f) => ({ filename: f.filename, bytes: f.content.length })),
  };
}
