import type { CrossTable } from "@/services/crosstable/crossTable.functions";
import {
  formatCheckInMethod,
  formatCheckInStatus,
  formatCheckedInTime,
  formatPlayerFieldValue,
  getPublicPlayerFieldVisibility,
} from "@/lib/tournaments/player-fields";
import { RESULT_LABELS, type ResultCode } from "@/services/round/rounds.schema";
import type { PublicStandings } from "@/services/public/public.types";
import { EXTENDED_TIEBREAK_LABELS } from "@/services/standings/standings.types";
import type { PublicRound, PublicTournamentSnapshot } from "@/services/public/public.types";

export type ReportId =
  | "standings"
  | "pairings"
  | "results"
  | "cross-table"
  | "round-pairing-result"
  | "player-list"
  | "playoff-bracket"
  | "playoff-summary"
  | "playoff-evaluation"
  | "final-results"
  | "final-results-summary";

export interface ReportColumn {
  key: string;
  label: string;
  /** Longer explanatory label for compact interactive table headers. */
  fullLabel?: string;
  /** Include this compact label in the public tiebreak-order legend. */
  showInTiebreakLegend?: boolean;
  align?: "left" | "right" | "center";
  /** Narrow columns render tighter in print. */
  numeric?: boolean;
}

/**
 * A player cell: the name stays the primary label, with the public
 * tournament-scoped registration number rendered as a subordinate second line.
 * `secondary` is null for legacy players that have no number — nothing is
 * invented, derived or placeholdered.
 */
export interface ReportPlayerCell {
  primary: string;
  secondary: string | null;
  /** Registered player id, used to render that player's assigned avatar. */
  playerId?: string | null;
  /**
   * Final-placement medal, set only once the tournament is complete:
   * gold/silver/bronze for the top three of the final standings.
   */
  medal?: "gold" | "silver" | "bronze";
}

export type ReportCell = string | number | ReportPlayerCell;

export function isPlayerCell(cell: ReportCell): cell is ReportPlayerCell {
  return typeof cell === "object" && cell !== null && "primary" in cell;
}

/** Plain-text rendering of any report cell (CSV, text exports, assertions). */
export function reportCellText(cell: ReportCell): string {
  if (isPlayerCell(cell)) {
    return cell.secondary ? `${cell.primary} (${cell.secondary})` : cell.primary;
  }
  return String(cell);
}

/** Builds a player cell from a name and an already-issued registration number. */
export function playerCell(
  name: string,
  registrationNumber?: string | null,
  playerId?: string | null,
): ReportPlayerCell {
  const cell: ReportPlayerCell = { primary: name, secondary: registrationNumber ?? null };
  if (playerId) cell.playerId = playerId;
  return cell;
}

/**
 * player_id -> registration_number, taken straight from the public snapshot
 * projection. Never computed here.
 */
export function registrationNumbersOf(
  snapshot: PublicTournamentSnapshot,
): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const p of snapshot.players) {
    if (p.registration_number) map.set(p.id, p.registration_number);
  }
  return map;
}

/**
 * Print-ready tabular model. Pure data — no React, no DOM — so reports can be
 * unit tested, rendered as HTML, or serialized to CSV without duplication
 * (ADR-0014).
 */
export interface ReportTable {
  id: ReportId;
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  rows: ReportCell[][];
  /** Footnote printed under the table (legend, tiebreak order, …). */
  footnotes: string[];
}

export const REPORT_LABELS: Record<ReportId, string> = {
  standings: "Standings",
  pairings: "Pairings",
  results: "Round Results",
  "cross-table": "Cross Table",
  "round-pairing-result": "Pairing & Result",
  "player-list": "Club",
  "playoff-bracket": "Playoff Bracket",
  "playoff-summary": "Playoff Summary",
  "playoff-evaluation": "Playoff Evaluation",

  "final-results": "Final Results",
  "final-results-summary": "Final Results Summary",
};

/** Compact public labels; report keys and standings calculations remain unchanged. */
export const TIEBREAK_SHORT_LABELS: Partial<Record<keyof typeof EXTENDED_TIEBREAK_LABELS, string>> =
  {
    buchholz_cut1: "BH-C1",
    buchholz: "BH",
    median: "Median",
    sonneborn_berger: "SB",
    cumulative: "Cum",
    cumulative_opp: "Cum-Opp",
    progressive: "Prog",
    direct_encounter: "DE",
    wins: "W",
    black_games: "Black",
    most_blacks: "Most B",
  };

export function formatScore(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1);
}

function header(snapshot: PublicTournamentSnapshot, extra?: string): string {
  const parts = [snapshot.tournament.name];
  if (extra) parts.push(extra);
  return parts.join(" — ");
}

export function buildClubReport(snapshot: PublicTournamentSnapshot): ReportTable {
  // Same visibility authority as the organizer roster (ADR-0014 keeps the
  // public projection PII-free; only contextual attributes are toggled).
  // There is no generic "Status"/"Active" column: participation is expressed by
  // the tournament's own results and pairings, not by a row-level flag.
  const visible = getPublicPlayerFieldVisibility(snapshot.tournament.player_fields);
  const columns: ReportTable["columns"] = [
    { key: "seed", label: "Seed", numeric: true, align: "right" },
    { key: "name", label: "Player" },
  ];
  if (visible.rating)
    columns.push({ key: "rating", label: "Rating", numeric: true, align: "right" });
  if (visible.federation) columns.push({ key: "federation", label: "Fed" });
  if (visible.club) columns.push({ key: "club", label: "Club" });
  // Check-in columns are opt-in per tournament (Player display configuration)
  // and scoped to this public Players report only.
  if (visible.checkInStatus) columns.push({ key: "check_in_status", label: "Check-in status" });
  if (visible.checkedInTime) columns.push({ key: "checked_in_time", label: "Checked-in time" });
  if (visible.checkInMethod) columns.push({ key: "check_in_method", label: "Check-in method" });

  return {
    id: "player-list",
    title: "Club",
    subtitle: header(snapshot, `${snapshot.players.length} players`),
    columns,
    rows: snapshot.players.map((p, i) => {
      const row: ReportCell[] = [
        p.seed ?? i + 1,
        playerCell(p.name, visible.registrationNumber ? p.registration_number : null, p.id),
      ];
      if (visible.rating) row.push(formatPlayerFieldValue(p.rating));
      if (visible.federation) row.push(formatPlayerFieldValue(p.federation));
      if (visible.club) row.push(formatPlayerFieldValue(p.club_name));
      if (visible.checkInStatus) row.push(formatCheckInStatus(p.checked_in));
      if (visible.checkedInTime)
        row.push(p.checked_in ? formatCheckedInTime(p.checked_in_at) : "—");
      if (visible.checkInMethod)
        row.push(p.checked_in ? formatCheckInMethod(p.check_in_method) : "—");
      return row;
    }),
    footnotes: [],
  };
}

/** Medals by final standing position; chess.com-style top-three recognition. */
/** Round cell for a player who was not part of that round's field. */
export const NOT_PAIRED_LABEL = "Not paired";

const PLACEMENT_MEDALS = ["gold", "silver", "bronze"] as const;

/**
 * Medals appear only once the event is truly over: either the organizer
 * finished the tournament, or every scheduled round is completed.
 */
function tournamentComplete(snapshot: PublicTournamentSnapshot): boolean {
  if (snapshot.tournament.status === "finished") return true;
  const completed = new Set(
    snapshot.rounds.filter((r) => r.status === "completed").map((r) => r.round_number),
  );
  return (
    snapshot.tournament.num_rounds > 0 &&
    Array.from({ length: snapshot.tournament.num_rounds }, (_, i) => i + 1).every((n) =>
      completed.has(n),
    )
  );
}

export function buildStandingsReport(
  snapshot: PublicTournamentSnapshot,
  standings: PublicStandings,
): ReportTable {
  const tb = standings.tiebreakOrder;
  const numbers = registrationNumbersOf(snapshot);
  const rounds = Array.from({ length: snapshot.tournament.num_rounds }, (_, index) => index + 1);
  const cellsByPlayer = new Map(
    (snapshot.crossTable.rows ?? []).map((row) => [row.player_id, row.cells]),
  );
  // A published round with no board for a player means they were not in that
  // round's field (e.g. joined later): 0 points, shown as "Not paired".
  const scoredRounds = new Set(
    snapshot.rounds.filter((r) => r.is_scored).map((r) => r.round_number),
  );
  return {
    id: "standings",
    title: "Standings",
    subtitle: header(
      snapshot,
      `after ${standings.roundsCounted} round${standings.roundsCounted === 1 ? "" : "s"}`,
    ),
    columns: [
      { key: "rank", label: "#", numeric: true, align: "center" },
      { key: "name", label: "Player" },
      { key: "score", label: "Pts.", numeric: true, align: "right" },
      {
        key: "tb",
        label: "TB",
        fullLabel: "Combined tie-break points",
        numeric: true,
        align: "right",
      },
      ...rounds.map((round) => ({
        key: `r${round}`,
        label: String(round),
        fullLabel: `Round ${round}`,
        numeric: true,
        align: "center" as const,
      })),
    ],
    rows: standings.rows.map((r, index) => {
      const nameCell = playerCell(r.name, numbers.get(r.player_id), r.player_id);
      const placementMedal = PLACEMENT_MEDALS[index];
      if (tournamentComplete(snapshot) && placementMedal) nameCell.medal = placementMedal;
      return [
        r.rank,
        nameCell,
        formatScore(r.score),
        tb.length
          ? formatScore(tb.reduce((total, key) => total + (r.tiebreaks[key] ?? 0), 0))
          : "—",
        ...rounds.map((round) => {
          const cell = cellsByPlayer.get(r.player_id)?.find((c) => c.round_number === round);
          const unpaired = !cell || (!cell.is_bye && !cell.opponent_id);
          if (unpaired) return scoredRounds.has(round) ? NOT_PAIRED_LABEL : "";
          if (cell.pending) return "";
          if (cell.is_bye) return "BYE";
          return cell.symbol ? `${cell.symbol}${cell.color ?? ""}` : "";
        }),
      ];
    }),
    footnotes: [],
  };
}

function resultLabel(code: ResultCode | null): string {
  if (!code) return "—";
  return RESULT_LABELS[code] ?? code;
}

export function resultScore(code: ResultCode | null): string {
  switch (code) {
    case "1-0":
      return "1 – 0";
    case "0-1":
      return "0 – 1";
    case "0.5-0.5":
      return "½ – ½";
    case "bye":
      return "1 – bye";
    case "forfeit_w":
      return "0 – 1 (F)";
    case "forfeit_b":
      return "1 – 0 (F)";
    case "unplayed":
      return "0 – 0";
    default:
      return "—";
  }
}

export function buildPairingsReport(
  snapshot: PublicTournamentSnapshot,
  round: PublicRound,
): ReportTable {
  return {
    id: "pairings",
    title: `Round ${round.round_number} Pairings`,
    subtitle: header(snapshot),
    columns: [
      { key: "board", label: "Bd", numeric: true, align: "right" },
      { key: "white", label: "White" },
      { key: "black", label: "Black" },
      { key: "result", label: "Result", align: "center" },
    ],
    rows: round.pairings.map((p) => [
      p.board_number,
      playerCell(p.white_name ?? "—", p.white_registration_number, p.white_player_id),
      p.is_bye
        ? "BYE"
        : playerCell(p.black_name ?? "—", p.black_registration_number, p.black_player_id),
      p.result_code ? resultScore(p.result_code) : "",
    ]),
    footnotes: [],
  };
}

export function buildRoundResultsReport(
  snapshot: PublicTournamentSnapshot,
  round: PublicRound,
): ReportTable {
  const played = round.pairings.filter((p) => p.result_code !== null);
  return {
    id: "results",
    title: `Round ${round.round_number} Results`,
    subtitle: header(snapshot, `${played.length}/${round.pairings.length} reported`),
    columns: [
      { key: "board", label: "Bd", numeric: true, align: "right" },
      { key: "white", label: "White" },
      { key: "score", label: "Score", align: "center" },
      { key: "black", label: "Black" },
      { key: "outcome", label: "Outcome" },
    ],
    rows: round.pairings.map((p) => [
      p.board_number,
      playerCell(p.white_name ?? "—", p.white_registration_number, p.white_player_id),
      resultScore(p.result_code),
      p.is_bye
        ? "BYE"
        : playerCell(p.black_name ?? "—", p.black_registration_number, p.black_player_id),
      resultLabel(p.result_code),
    ]),
    footnotes: [],
  };
}

export function buildCrossTableReport(
  snapshot: PublicTournamentSnapshot,
  crossTable: CrossTable,
): ReportTable {
  const numbers = registrationNumbersOf(snapshot);
  const showRating = getPublicPlayerFieldVisibility(snapshot.tournament.player_fields).rating;
  return {
    id: "cross-table",
    title: "Cross Table",
    subtitle: header(snapshot),
    columns: [
      { key: "name", label: "Player" },
      ...(showRating
        ? [{ key: "rating", label: "Rating", numeric: true, align: "right" as const }]
        : []),
      ...crossTable.rounds.map((rn) => ({
        key: `r${rn}`,
        label: `R${rn}`,
        align: "center" as const,
      })),
      { key: "total", label: "Total", numeric: true, align: "right" },
    ],
    rows: crossTable.rows.map((row) => [
      playerCell(row.name, numbers.get(row.player_id), row.player_id),
      ...(showRating ? [row.rating] : []),
      ...row.cells.map((c) =>
        c.pending ? "—" : c.is_bye ? "+" : `${c.symbol}${c.color ? c.color.toLowerCase() : ""}`,
      ),
      formatScore(row.score),
    ]),
    footnotes: ["1 = win, ½ = draw, 0 = loss, + = bye, F = forfeit; w/b indicates colour."],
  };
}

/** Label for a board whose result has not been reported yet. */
export const PENDING_RESULT_LABEL = "Pending";

/**
 * One section per round: each board appears once with both players and its
 * recorded result, replacing the separate Pairings + Round Results tables.
 */
export function buildRoundPairingResultReport(
  snapshot: PublicTournamentSnapshot,
  round: PublicRound,
): ReportTable {
  const reported = round.pairings.filter((p) => p.result_code !== null).length;
  const subtitle =
    round.pairings.length === 0
      ? header(snapshot, "not paired yet")
      : header(snapshot, `${reported}/${round.pairings.length} reported`);
  return {
    id: "round-pairing-result",
    title: `Round ${round.round_number} Pairing & Result`,
    subtitle,
    columns: [
      { key: "board", label: "Bd", numeric: true, align: "right" },
      { key: "white", label: "White" },
      { key: "result", label: "Result", align: "center" },
      { key: "black", label: "Black" },
    ],
    rows: [...round.pairings]
      .sort((a, b) => a.board_number - b.board_number)
      .map((p) => [
        p.board_number,
        playerCell(p.white_name ?? "—", p.white_registration_number, p.white_player_id),
        p.result_code ? resultScore(p.result_code) : p.is_bye ? "1 – bye" : PENDING_RESULT_LABEL,
        p.is_bye
          ? "BYE"
          : playerCell(p.black_name ?? "—", p.black_registration_number, p.black_player_id),
      ]),
    footnotes: round.pairings.length === 0 ? ["This round has not been paired yet."] : [],
  };
}

/**
 * Printable results: Standings, Players, then one combined Pairing & Result
 * section for every round (1..num_rounds plus any extra recorded round), in
 * ascending order. Previously only the latest round was printed.
 */
export function buildAllReports(
  snapshot: PublicTournamentSnapshot,
  standings: PublicStandings,
  _crossTable?: CrossTable,
): ReportTable[] {
  const byNumber = new Map<number, PublicRound>();
  for (const r of snapshot.rounds)
    if (!byNumber.has(r.round_number)) byNumber.set(r.round_number, r);
  const numbers = new Set<number>(byNumber.keys());
  for (let n = 1; n <= snapshot.tournament.num_rounds; n++) numbers.add(n);

  const tables: ReportTable[] = [
    buildStandingsReport(snapshot, standings),
    { ...buildClubReport(snapshot), title: "Players" },
  ];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const round: PublicRound = byNumber.get(n) ?? {
      round_number: n,
      status: "pending",
      published_at: null,
      completed_at: null,
      is_scored: false,
      pairings: [],
    };
    tables.push(buildRoundPairingResultReport(snapshot, round));
  }
  return tables;
}
