import type { ReportTable } from "./tournament-reports";
import {
  PLAYOFF_MATCH_RESULT_LABELS,
  PLAYOFF_PURPOSE_LABELS,
  PLAYOFF_TYPE_LABELS,
  type PlayoffBundle,
} from "@/services/playoffs/playoffs.types";
import { playerNameMap } from "@/services/playoffs/playoffs.mappers";
import type { PlayoffRequirementEvaluation } from "@/services/playoffs/playoff-requirement";
import { PLAYOFF_EVALUATION_STATUS_LABELS } from "@/services/playoffs/playoff-configuration";

/**
 * Playoff report models (Phase 14, ADR-0018). Pure data, rendered by the same
 * `ReportTableView` / CSV pipeline as every other report (ADR-0014). Playoff
 * scores are never mixed into Swiss standings.
 */

function subtitle(bundle: PlayoffBundle): string {
  const p = bundle.playoff;
  return `${p.name} — ${PLAYOFF_TYPE_LABELS[p.type]} · ${PLAYOFF_PURPOSE_LABELS[p.purpose]}`;
}

function label(name: string | undefined, seed: number | undefined): string {
  if (!name) return "—";
  return seed ? `${name} (#${seed})` : name;
}

export function buildPlayoffBracketReport(bundle: PlayoffBundle): ReportTable {
  const names = playerNameMap(bundle);
  const seeds = new Map(bundle.players.map((p) => [p.player_id, p.seed]));
  const rows = bundle.rounds.flatMap((round) =>
    round.matches.map((m) => [
      round.label,
      m.board_number,
      m.is_bye
        ? label(names.get(m.white_player_id ?? ""), seeds.get(m.white_player_id ?? ""))
        : label(names.get(m.white_player_id ?? ""), seeds.get(m.white_player_id ?? "")),
      m.is_bye
        ? "bye"
        : label(names.get(m.black_player_id ?? ""), seeds.get(m.black_player_id ?? "")),
      m.is_bye ? "—" : m.result ? PLAYOFF_MATCH_RESULT_LABELS[m.result] : "pending",
      m.winner_player_id ? (names.get(m.winner_player_id) ?? "—") : "—",
    ]),
  );

  const footnotes = ["Playoff results do not affect tournament standings or tiebreaks."];
  if (bundle.rounds.some((r) => r.matches.some((m) => m.replay_count > 0))) {
    footnotes.push("Drawn matches are replayed; the bracket only advances on a decisive result.");
  }

  return {
    id: "playoff-bracket",
    title: "Playoff Bracket",
    subtitle: subtitle(bundle),
    columns: [
      { key: "round", label: "Round" },
      { key: "board", label: "Board", numeric: true, align: "right" },
      { key: "white", label: "White" },
      { key: "black", label: "Black" },
      { key: "result", label: "Result", align: "center" },
      { key: "winner", label: "Winner" },
    ],
    rows,
    footnotes,
  };
}

/**
 * Champion summary: the Swiss leader(s), whether tiebreaks decided it, and the
 * playoff champion when the bracket is finished.
 */
export function buildPlayoffSummaryReport(
  bundle: PlayoffBundle,
  swissLeaders: readonly { name: string; score: number }[],
): ReportTable {
  const leaders = swissLeaders.map((l) => l.name).join(" / ") || "—";
  const topScore = swissLeaders[0]?.score;
  const rows: (string | number)[][] = [
    ["Swiss leader(s)", leaders],
    ["Swiss score", topScore == null ? "—" : String(topScore)],
    ["Decided by", swissLeaders.length > 1 ? "Playoff" : "Tiebreaks"],
    ["Playoff", `${bundle.playoff.name} · ${PLAYOFF_TYPE_LABELS[bundle.playoff.type]}`],
    ["Purpose", PLAYOFF_PURPOSE_LABELS[bundle.playoff.purpose]],
    ["Status", bundle.playoff.status],
    ["Playoff champion", bundle.champion_name ?? "Undecided"],
  ];

  return {
    id: "playoff-summary",
    title: "Playoff Summary",
    subtitle: subtitle(bundle),
    columns: [
      { key: "field", label: "Field" },
      { key: "value", label: "Value" },
    ],
    rows,
    footnotes: ["The playoff decides the title only; Swiss scores stay unchanged."],
  };
}

export function buildPlayoffReports(
  bundle: PlayoffBundle,
  swissLeaders: readonly { name: string; score: number }[],
): ReportTable[] {
  return [buildPlayoffSummaryReport(bundle, swissLeaders), buildPlayoffBracketReport(bundle)];
}

/**
 * Playoff Evaluation Report (Phase 14.3, ADR-0020). Shows why the system did
 * or did not require a playoff, straight from the pure evaluation service.
 */
export function buildPlayoffEvaluationReport(
  evaluation: PlayoffRequirementEvaluation,
): ReportTable {
  const rows: (string | number)[][] = [
    ["Purpose", PLAYOFF_PURPOSE_LABELS[evaluation.purpose]],
    ["Evaluated", evaluation.evaluated ? "Yes" : "Not yet — tournament in progress"],
    ["Playoff required", evaluation.required ? "Yes" : "No"],
    ["Configuration status", PLAYOFF_EVALUATION_STATUS_LABELS[evaluation.status]],
    ["Playoff format", evaluation.configuration.providerLabel],
    ["Maximum supported players", evaluation.configuration.maxPlayers],
    ["Qualified player count", evaluation.configuration.qualifiedPlayerCount],
    [
      "Configuration valid",
      evaluation.configurationValid ? "Yes" : `No — ${evaluation.configuration.reason ?? ""}`,
    ],
    ["Reason", evaluation.reason],
    [
      "Qualified players",
      evaluation.qualified.length === 0
        ? "—"
        : evaluation.qualified.map((q) => `${q.name} (#${q.rank}, ${q.score})`).join(", "),
    ],
    [
      "Unresolved ranks",
      evaluation.unresolved_ranks.length === 0 ? "—" : evaluation.unresolved_ranks.join(", "),
    ],
    ["Evaluated at", new Date(evaluation.evaluated_at).toLocaleString()],
  ];

  return {
    id: "playoff-evaluation",
    title: "Playoff Evaluation",
    subtitle: "Automatic playoff requirement evaluation (ADR-0020)",
    columns: [
      { key: "field", label: "Field" },
      { key: "value", label: "Value" },
    ],
    rows,
    footnotes: [
      "Requirement is derived from the resolved standings; tiebreaks are never recomputed here.",
    ],
  };
}
