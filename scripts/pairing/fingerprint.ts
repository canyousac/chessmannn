/**
 * Phase 16.2 (ADR-0025) — behavioural fingerprint harness (dev-only).
 *
 * Replays the full validation corpus, the synthetic stress tiers and a set of
 * extra odd/even field sizes through the production `DutchSwissProvider`, then
 * writes a fingerprint of *every observable output* of every round:
 *
 *   - board number, white id, black id (or BYE) for each pairing
 *   - the bye player id
 *   - the proposal metadata the app consumes (forced repeats, relaxations,
 *     warnings) as reported by the provider
 *
 * Two runs of the same commit must produce byte-identical files; a run before
 * and after a performance optimisation must *also* produce byte-identical
 * files, which is the acceptance gate for ADR-0025.
 *
 *   bunx vite-node scripts/pairing/fingerprint.ts -- --out .perf/baseline.json
 *   bunx vite-node scripts/pairing/fingerprint.ts -- --out .perf/after.json --compare .perf/baseline.json
 *
 * Nothing here is imported by production code.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { simulateTournament, syntheticRoster, type Simulation } from "./validation/simulate";
import { STRESS_TIERS, VALIDATION_TOURNAMENTS } from "./validation/tournaments";

interface Case {
  label: string;
  players: ReturnType<typeof syntheticRoster>;
  totalRounds: number;
}

interface CaseFingerprint {
  label: string;
  players: number;
  rounds: number;
  /** Full observable output of the tournament, round by round. */
  detail: string[];
  /** Stable digest of `detail`. */
  digest: string;
  totalMs: number;
  slowestRoundMs: number;
}

interface FingerprintFile {
  version: 1;
  cases: CaseFingerprint[];
  digest: string;
}

/** Extra field sizes that the corpus does not already cover. */
const EXTRA_TIERS: Case[] = [
  { label: "Fingerprint tier — 9 players, 9 rounds", players: syntheticRoster(9), totalRounds: 9 },
  {
    label: "Fingerprint tier — 51 players, 9 rounds",
    players: syntheticRoster(51),
    totalRounds: 9,
  },
  {
    label: "Fingerprint tier — 101 players, 9 rounds",
    players: syntheticRoster(101),
    totalRounds: 9,
  },
  {
    label: "Fingerprint tier — 301 players, 9 rounds",
    players: syntheticRoster(301),
    totalRounds: 9,
  },
  {
    label: "Fingerprint tier — 501 players, 11 rounds",
    players: syntheticRoster(501),
    totalRounds: 11,
  },
];

function cases(): Case[] {
  const corpus = [...VALIDATION_TOURNAMENTS, ...STRESS_TIERS].map((t) => ({
    label: t.label,
    players: t.players,
    totalRounds: t.totalRounds,
  }));
  return [...corpus, ...EXTRA_TIERS];
}

/**
 * Every field the app can observe from a proposal. Timing is deliberately
 * excluded — it is reported separately and must never affect the digest.
 */
function describe(sim: Simulation): string[] {
  return sim.rounds.map((r) => {
    const p = r.proposal;
    const boards = p.pairings
      .map(
        (x) =>
          `${x.board_number}:${x.white_player_id}-${x.black_player_id ?? "BYE"}` +
          `${x.is_bye ? ":bye" : ""}`,
      )
      .join(",");
    const m = p.metadata;
    const meta = [
      `bye=${p.bye_player_id ?? "none"}`,
      `provider=${p.provider_id}`,
      `repeats=${(m?.forced_repeats ?? [])
        .map((f) => `${f.white_player_id}-${f.black_player_id}:${f.reason}`)
        .join("+")}`,
      `c11=${m?.relaxed_color_constraints ?? 0}`,
      `colour=${m?.colour_relaxations ?? 0}`,
      `notes=${(m?.notes ?? []).join(";")}`,
    ].join(" ");
    return `r${r.round} ${meta} | ${boards}`;
  });
}

function digestOf(lines: string[]): string {
  return createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 32);
}

function run(): FingerprintFile {
  const out: CaseFingerprint[] = [];
  for (const c of cases()) {
    const sim = simulateTournament(c.players, { totalRounds: c.totalRounds });
    const detail = describe(sim);
    const totalMs = sim.rounds.reduce((s, r) => s + r.elapsedMs, 0);
    const slowestRoundMs = sim.rounds.reduce((m, r) => Math.max(m, r.elapsedMs), 0);
    out.push({
      label: c.label,
      players: c.players.length,
      rounds: sim.rounds.length,
      detail,
      digest: digestOf(detail),
      totalMs,
      slowestRoundMs,
    });
    console.log(
      `${c.label.padEnd(58)} | ${String(c.players.length).padStart(4)}p | ` +
        `${String(sim.rounds.length).padStart(2)}r | ${digestOf(detail)} | ` +
        `total ${totalMs.toFixed(1)}ms | slowest ${slowestRoundMs.toFixed(1)}ms`,
    );
  }
  return { version: 1, cases: out, digest: digestOf(out.map((c) => `${c.label}=${c.digest}`)) };
}

function compare(current: FingerprintFile, baselinePath: string): number {
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as FingerprintFile;
  const byLabel = new Map(baseline.cases.map((c) => [c.label, c]));
  let diffs = 0;

  console.log(`\nComparing against ${baselinePath}\n`);
  console.log(
    `${"case".padEnd(58)} | ${"fingerprint".padEnd(11)} | before -> after (total ms)`.trimEnd(),
  );
  for (const c of current.cases) {
    const b = byLabel.get(c.label);
    if (!b) {
      console.log(`${c.label.padEnd(58)} | NEW CASE`);
      continue;
    }
    const same = b.digest === c.digest;
    if (!same) diffs += 1;
    const speedup = b.totalMs > 0 ? b.totalMs / c.totalMs : 1;
    console.log(
      `${c.label.padEnd(58)} | ${(same ? "IDENTICAL" : "DIFFERENT").padEnd(11)} | ` +
        `${b.totalMs.toFixed(1)} -> ${c.totalMs.toFixed(1)} (${speedup.toFixed(2)}x)`,
    );
    if (!same) {
      const firstDiff = c.detail.findIndex((line, i) => line !== b.detail[i]);
      console.log(`  first differing round: index ${firstDiff}`);
      console.log(`  baseline: ${b.detail[firstDiff]?.slice(0, 200)}`);
      console.log(`  current : ${c.detail[firstDiff]?.slice(0, 200)}`);
    }
  }

  const beforeTotal = baseline.cases.reduce((s, c) => s + c.totalMs, 0);
  const afterTotal = current.cases.reduce((s, c) => s + c.totalMs, 0);
  console.log(
    `\ncorpus total: ${beforeTotal.toFixed(1)}ms -> ${afterTotal.toFixed(1)}ms ` +
      `(${(beforeTotal / afterTotal).toFixed(2)}x)`,
  );
  console.log(
    diffs === 0
      ? "FINGERPRINTS IDENTICAL — behaviour preserved."
      : `${diffs} case(s) DIFFER — behaviour changed, stop and revert.`,
  );
  return diffs;
}

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const current = run();
console.log(`\ncorpus digest: ${current.digest}`);

const outPath = argValue("--out");
if (outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  console.log(`wrote ${outPath}`);
}

const baselinePath = argValue("--compare");
if (baselinePath) {
  const diffs = compare(current, baselinePath);
  if (diffs > 0) process.exit(1);
}
