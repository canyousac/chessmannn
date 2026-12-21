/**
 * Phase 16.1.1 — validation suite CLI (dev-only).
 *
 * Replays the validation corpus and the synthetic stress tiers through the
 * production `DutchSwissProvider`, audits every round against the FIDE
 * checklist, and prints the table that backs
 * `docs/validation/PAIRING_VALIDATION_REPORT.md`.
 *
 *   bunx vite-node scripts/pairing/validation-suite.ts
 *   bunx vite-node scripts/pairing/validation-suite.ts -- --json .validation/report.json
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { auditSimulation, signature, type AuditReport } from "./validation/audit";
import { simulateTournament } from "./validation/simulate";
import { STRESS_TIERS, VALIDATION_TOURNAMENTS } from "./validation/tournaments";

function run(): AuditReport[] {
  const reports: AuditReport[] = [];
  for (const t of [...VALIDATION_TOURNAMENTS, ...STRESS_TIERS]) {
    const sim = simulateTournament(t.players, { totalRounds: t.totalRounds });
    const report = auditSimulation(t.label, sim);
    const repeat = simulateTournament(t.players, { totalRounds: t.totalRounds });
    const deterministic = signature(sim) === signature(repeat);
    if (!deterministic) {
      report.findings.push({
        round: 0,
        code: "coverage",
        severity: "violation",
        message: "non-deterministic output across identical runs",
      });
      report.violations += 1;
    }
    reports.push(report);
    console.log(
      `${t.label.padEnd(58)} | ${String(report.players).padStart(4)}p | ` +
        `${String(report.rounds).padStart(2)}r | violations ${report.violations} | ` +
        `quality ${report.qualityNotes} | forced repeats ` +
        `${report.metrics.reduce((s, m) => s + m.forcedRepeats, 0)} | C.11 relaxed ` +
        `${report.metrics.reduce((s, m) => s + m.relaxedColorConstraints, 0)} | ` +
        `total ${report.totalMs.toFixed(0)}ms | slowest ${report.slowestRoundMs.toFixed(0)}ms | ` +
        `${deterministic ? "deterministic" : "NON-DETERMINISTIC"}`,
    );
  }
  return reports;
}

const reports = run();
const totalViolations = reports.reduce((s, r) => s + r.violations, 0);
console.log(
  totalViolations === 0
    ? "\nNo FIDE absolute-criterion violations across the corpus."
    : `\n${totalViolations} violation(s) — inspect the findings above.`,
);

const jsonFlag = process.argv.indexOf("--json");
if (jsonFlag >= 0 && process.argv[jsonFlag + 1]) {
  const path = process.argv[jsonFlag + 1];
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(reports, null, 2));
  console.log(`wrote ${path}`);
}
