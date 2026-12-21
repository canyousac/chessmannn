/**
 * Phase 16.1.1 — FIDE checklist auditor (dev-only).
 *
 * Audits a simulated tournament against the absolute FIDE Dutch criteria and
 * records the relative-criterion pressure (colour preferences, floats) so a
 * difference from a published pairing can be classified as
 * A (exact) / B (equally legal) / C (quality) / D (rule violation).
 *
 * The auditor is read-only: it never touches the engine or its output.
 */

import type { PairingCandidate } from "../../../src/lib/pairing";
import type { Simulation } from "./simulate";

export type Severity = "violation" | "quality";

export interface AuditFinding {
  round: number;
  code:
    | "coverage"
    | "duplicate_player"
    | "rematch"
    | "bye_count"
    | "bye_repeat"
    | "bye_inactive"
    | "three_same_colours"
    | "absolute_colour_preference"
    | "strong_colour_preference"
    | "float_direction"
    | "score_group_distance";
  severity: Severity;
  message: string;
}

export interface RoundMetrics {
  round: number;
  boards: number;
  byePlayerId: string | null;
  elapsedMs: number;
  forcedRepeats: number;
  relaxedColorConstraints: number;
  upfloats: number;
  downfloats: number;
  maxScoreDistance: number;
  unsatisfiedStrongPreferences: number;
}

export interface AuditReport {
  label: string;
  players: number;
  rounds: number;
  findings: AuditFinding[];
  metrics: RoundMetrics[];
  violations: number;
  qualityNotes: number;
  totalMs: number;
  slowestRoundMs: number;
}

function colourImbalance(colors: Array<"W" | "B">): number {
  return colors.filter((c) => c === "W").length - colors.filter((c) => c === "B").length;
}

function absolutePreference(colors: Array<"W" | "B">): "W" | "B" | null {
  if (colors.length === 0) return null;
  const diff = colourImbalance(colors);
  if (Math.abs(diff) > 1) return diff > 0 ? "B" : "W";
  if (colors.length >= 2 && colors[colors.length - 1] === colors[colors.length - 2]) {
    return colors[colors.length - 1] === "W" ? "B" : "W";
  }
  return null;
}

function strongPreference(colors: Array<"W" | "B">): "W" | "B" | null {
  if (absolutePreference(colors)) return null;
  const diff = colourImbalance(colors);
  if (diff === 1) return "B";
  if (diff === -1) return "W";
  return null;
}

export function auditSimulation(label: string, sim: Simulation): AuditReport {
  const findings: AuditFinding[] = [];
  const metrics: RoundMetrics[] = [];
  const byeCounts = new Map<string, number>();

  for (const outcome of sim.rounds) {
    const { round, proposal, candidates } = outcome;
    const byId = new Map<string, PairingCandidate>(candidates.map((c) => [c.player_id, c]));
    const active = candidates.length;
    const seen = new Map<string, number>();
    let byes = 0;
    let upfloats = 0;
    let downfloats = 0;
    let maxScoreDistance = 0;
    let unsatisfiedStrong = 0;

    for (const board of proposal.pairings) {
      const ids = board.is_bye
        ? [board.white_player_id]
        : [board.white_player_id, board.black_player_id as string];
      for (const id of ids) seen.set(id, (seen.get(id) ?? 0) + 1);

      if (board.is_bye) {
        byes += 1;
        const player = byId.get(board.white_player_id);
        if (!player) {
          findings.push({
            round,
            code: "bye_inactive",
            severity: "violation",
            message: `bye given to non-active player ${board.white_player_id}`,
          });
          continue;
        }
        const prior = byeCounts.get(player.player_id) ?? 0;
        if (prior > 0 || player.has_received_bye) {
          findings.push({
            round,
            code: "bye_repeat",
            severity: "quality",
            message: `${player.name} received a repeat bye (prior byes: ${Math.max(prior, player.has_received_bye ? 1 : 0)})`,
          });
        }
        byeCounts.set(player.player_id, prior + 1);
        continue;
      }

      const white = byId.get(board.white_player_id);
      const black = byId.get(board.black_player_id as string);
      if (!white || !black) {
        findings.push({
          round,
          code: "coverage",
          severity: "violation",
          message: `board ${board.board_number} seats a player outside the active field`,
        });
        continue;
      }

      // C1 — no rematch.
      if (white.opponents.includes(black.player_id)) {
        findings.push({
          round,
          code: "rematch",
          severity: "violation",
          message: `${white.name} vs ${black.name} is a rematch`,
        });
      }

      // C.11 — never three identical colours in a row.
      for (const [player, colour] of [
        [white, "W"],
        [black, "B"],
      ] as const) {
        const c = [...player.colors, colour];
        if (
          c.length >= 3 &&
          c[c.length - 1] === c[c.length - 2] &&
          c[c.length - 2] === c[c.length - 3]
        ) {
          findings.push({
            round,
            code: "three_same_colours",
            severity: "quality",
            message: `${player.name} plays ${colour} three rounds running`,
          });
        }
      }

      // Absolute colour preference (Article 1.6.2.1).
      const wAbs = absolutePreference(white.colors);
      const bAbs = absolutePreference(black.colors);
      // FIDE Article 1.7 / C.04.3: in the final round the same-absolute-
      // preference restriction does not apply to topscorers.
      const isTopscorer = (score: number) =>
        round === sim.totalRounds && score > (sim.totalRounds - 1) * 0.5;
      const exempt = isTopscorer(white.score) || isTopscorer(black.score);
      if (!exempt && (wAbs === "B" || bAbs === "W")) {
        findings.push({
          round,
          code: "absolute_colour_preference",
          severity: "quality",
          message: `absolute preference unmet on board ${board.board_number} (${white.name} / ${black.name})`,
        });
      }
      if (strongPreference(white.colors) === "B") unsatisfiedStrong += 1;
      if (strongPreference(black.colors) === "W") unsatisfiedStrong += 1;

      // Float direction and score-group distance.
      const distance = Math.abs(white.score - black.score);
      maxScoreDistance = Math.max(maxScoreDistance, distance);
      if (distance > 0) {
        downfloats += 1;
        upfloats += 1;
      }
    }

    for (const [id, count] of seen) {
      if (count > 1) {
        findings.push({
          round,
          code: "duplicate_player",
          severity: "violation",
          message: `${byId.get(id)?.name ?? id} is seated ${count} times`,
        });
      }
    }
    if (seen.size !== active) {
      findings.push({
        round,
        code: "coverage",
        severity: "violation",
        message: `${active - seen.size} active player(s) unpaired`,
      });
    }
    const expectedByes = active % 2;
    if (byes !== expectedByes) {
      findings.push({
        round,
        code: "bye_count",
        severity: "violation",
        message: `${byes} bye(s) for a field of ${active}; expected ${expectedByes}`,
      });
    }

    metrics.push({
      round,
      boards: proposal.pairings.filter((p) => !p.is_bye).length,
      byePlayerId: proposal.bye_player_id,
      elapsedMs: outcome.elapsedMs,
      forcedRepeats: proposal.metadata?.forced_repeats.length ?? 0,
      relaxedColorConstraints: proposal.metadata?.relaxed_color_constraints ?? 0,
      upfloats,
      downfloats,
      maxScoreDistance,
      unsatisfiedStrongPreferences: unsatisfiedStrong,
    });
  }

  const totalMs = metrics.reduce((sum, m) => sum + m.elapsedMs, 0);
  return {
    label,
    players: sim.players.length,
    rounds: sim.rounds.length,
    findings,
    metrics,
    violations: findings.filter((f) => f.severity === "violation").length,
    qualityNotes: findings.filter((f) => f.severity === "quality").length,
    totalMs,
    slowestRoundMs: metrics.reduce((max, m) => Math.max(max, m.elapsedMs), 0),
  };
}

/** Board-set signature used for determinism comparisons. */
export function signature(sim: Simulation): string {
  return sim.rounds
    .map((r) =>
      r.proposal.pairings
        .map((p) => `${p.board_number}:${p.white_player_id}-${p.black_player_id ?? "BYE"}`)
        .join(","),
    )
    .join("|");
}
