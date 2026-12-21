import type { ReportTable } from "./tournament-reports";
import { formatScore, playerCell } from "./tournament-reports";
import type { FinalResults } from "@/services/final-results/final-results.types";

/**
 * Final Results report (Phase 14.1, ADR-0019). Derived, never persisted, and
 * strictly additive: the Swiss / Round Robin standings report is unchanged.
 */
export function buildFinalResultsReport(
  results: FinalResults,
  tournamentName: string,
  /** player_id -> registration_number from the public snapshot projection. */
  registrationNumbers?: ReadonlyMap<string, string>,
): ReportTable {
  const subtitle = results.has_playoff
    ? `${tournamentName} — official placings after ${results.playoff_name ?? "the playoff"}`
    : `${tournamentName} — final placings (no playoff)`;

  const footnotes = [
    "Final Results are derived from the frozen standings and the playoff bracket; tournament scores and tiebreaks are unchanged.",
  ];
  if (results.has_playoff) {
    footnotes.push(
      "Players eliminated in the same playoff round keep their Swiss / Round Robin order.",
    );
  }

  if (results.status === "pending") {
    return {
      id: "final-results",
      title: "Final Results",
      subtitle,
      columns: [
        { key: "field", label: "Field" },
        { key: "value", label: "Value" },
      ],
      rows: [
        ["Status", "Pending"],
        ["Reason", results.pending_reason ?? "Playoff in progress"],
        ["Standings winner", results.standings_winner_name ?? "—"],
      ],
      footnotes,
    };
  }

  return {
    id: "final-results",
    title: "Final Results",
    subtitle,
    columns: [
      { key: "rank", label: "Final Rank", numeric: true, align: "right" },
      { key: "player", label: "Player" },
      { key: "standings_rank", label: "Standings Rank", numeric: true, align: "right" },
      { key: "score", label: "Score", numeric: true, align: "right" },
      { key: "exit", label: "Playoff Exit" },
      { key: "title", label: "Title" },
    ],
    rows: results.rows.map((r) => [
      r.final_rank,
      playerCell(r.name, registrationNumbers?.get(r.player_id), r.player_id),
      r.standings_rank,
      formatScore(r.score),
      results.has_playoff ? r.exit.label : "—",
      r.is_champion ? "Champion" : r.is_runner_up && results.has_playoff ? "Runner-up" : "",
    ]),
    footnotes,
  };
}

/** Champion / runner-up header block, useful as a compact summary table. */
export function buildFinalResultsSummaryReport(
  results: FinalResults,
  tournamentName: string,
): ReportTable {
  return {
    id: "final-results-summary",
    title: "Final Results Summary",
    subtitle: tournamentName,
    columns: [
      { key: "field", label: "Field" },
      { key: "value", label: "Value" },
    ],
    rows: [
      ["Standings winner", results.standings_winner_name ?? "—"],
      ["Champion", results.champion_name ?? "Pending"],
      ["Runner-up", results.runner_up_name ?? (results.has_playoff ? "Pending" : "—")],
      ["Playoff", results.has_playoff ? (results.playoff_name ?? "Yes") : "None"],
      [
        "Playoff status",
        results.has_playoff ? (results.playoff_status ?? "unknown") : "not applicable",
      ],
    ],
    footnotes: ["Derived on read — no final placings are stored."],
  };
}
