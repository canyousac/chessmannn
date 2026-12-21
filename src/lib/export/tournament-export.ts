import type { CrossTable } from "@/services/crosstable/crossTable.functions";
import type { PublicStandings, PublicTournamentSnapshot } from "@/services/public/public.types";
import { registrationNumbersOf } from "@/lib/reports/tournament-reports";
import { buildStandingsReport, reportCellText } from "@/lib/reports/tournament-reports";
import { getPublicPlayerFieldVisibility } from "@/lib/tournaments/player-fields";
import { toCsv, toJson } from "./csv";

export type ExportFormat = "csv" | "json";
export type ExportDataset = "players" | "pairings" | "results" | "standings" | "cross-table";

export interface ExportFile {
  filename: string;
  mime: string;
  content: string;
}

export const EXPORT_DATASET_LABELS: Record<ExportDataset, string> = {
  players: "Players",
  pairings: "Pairings",
  results: "Results",
  standings: "Standings",
  "cross-table": "Cross Table",
};

function file(slug: string, dataset: ExportDataset, format: ExportFormat, content: string) {
  return {
    filename: `${slug}-${dataset}.${format}`,
    mime: format === "csv" ? "text/csv" : "application/json",
    content,
  };
}

/**
 * Exports mirror the on-screen public tables: the tournament's Player display
 * configuration decides which player-identity fields are emitted. Calculation
 * fields (score, W/D/L, tiebreaks, rank, board, result) are always emitted.
 */
function visibilityOf(snapshot: PublicTournamentSnapshot) {
  return getPublicPlayerFieldVisibility(snapshot.tournament.player_fields);
}

function num(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/* ------------------------------------------------------------------ */
/* Records — the canonical JSON shape for each dataset                  */
/* ------------------------------------------------------------------ */

export function playerRecords(snapshot: PublicTournamentSnapshot) {
  const visible = visibilityOf(snapshot);
  return snapshot.players.map((p, i) => ({
    seed: p.seed ?? i + 1,
    player_id: p.id,
    name: p.name,
    ...(visible.registrationNumber ? { registration_number: p.registration_number } : {}),
    ...(visible.rating ? { rating: p.rating } : {}),
    ...(visible.federation ? { federation: p.federation } : {}),
    ...(visible.club ? { club: p.club_name } : {}),
    is_active: p.is_active,
  }));
}

export function pairingRecords(snapshot: PublicTournamentSnapshot) {
  return snapshot.rounds.flatMap((r) =>
    r.pairings.map((p) => ({
      round: r.round_number,
      board: p.board_number,
      white_player_id: p.white_player_id,
      white: p.white_name,
      white_registration_number: p.white_registration_number,
      black_player_id: p.black_player_id,
      black: p.is_bye ? null : p.black_name,
      black_registration_number: p.is_bye ? null : p.black_registration_number,
      is_bye: p.is_bye,
    })),
  );
}

export function resultRecords(snapshot: PublicTournamentSnapshot) {
  return snapshot.rounds.flatMap((r) =>
    r.pairings.map((p) => ({
      round: r.round_number,
      board: p.board_number,
      white: p.white_name,
      white_registration_number: p.white_registration_number,
      black: p.is_bye ? null : p.black_name,
      black_registration_number: p.is_bye ? null : p.black_registration_number,
      result_code: p.result_code,
      white_score: p.white_score,
      black_score: p.white_score === null || p.is_bye ? null : 1 - p.white_score,
    })),
  );
}

export function standingsRecords(
  standings: PublicStandings,
  registrationNumbers?: ReadonlyMap<string, string>,
  options?: { rating?: boolean },
) {
  const showRating = options?.rating ?? true;
  return standings.rows.map((r) => ({
    rank: r.rank,
    player_id: r.player_id,
    name: r.name,
    registration_number: registrationNumbers?.get(r.player_id) ?? null,
    ...(showRating ? { rating: r.rating } : {}),
    score: r.score,
    wins: r.wins,
    draws: r.draws,
    losses: r.losses,
    games_played: r.gamesPlayed,
    byes: r.byes,
    tiebreaks: Object.fromEntries(standings.tiebreakOrder.map((k) => [k, r.tiebreaks[k] ?? 0])),
  }));
}

export function crossTableRecords(
  crossTable: CrossTable,
  registrationNumbers?: ReadonlyMap<string, string>,
  options?: { rating?: boolean },
) {
  const showRating = options?.rating ?? true;
  return crossTable.rows.map((row) => ({
    player_id: row.player_id,
    name: row.name,
    registration_number: registrationNumbers?.get(row.player_id) ?? null,
    ...(showRating ? { rating: row.rating } : {}),
    score: row.score,
    rounds: row.cells.map((c) => ({
      round: c.round_number,
      opponent: c.opponent_name,
      color: c.color,
      symbol: c.symbol,
      score: c.score,
      is_bye: c.is_bye,
      pending: c.pending,
    })),
  }));
}

/* ------------------------------------------------------------------ */
/* Files                                                                */
/* ------------------------------------------------------------------ */

export function exportPlayers(
  snapshot: PublicTournamentSnapshot,
  format: ExportFormat,
): ExportFile {
  const visible = visibilityOf(snapshot);
  const records = playerRecords(snapshot);
  const content =
    format === "json"
      ? toJson({ tournament: snapshot.tournament.slug, players: records })
      : toCsv(
          [
            "seed",
            "player_id",
            "name",
            ...(visible.registrationNumber ? ["registration_number"] : []),
            ...(visible.rating ? ["rating"] : []),
            ...(visible.federation ? ["federation"] : []),
            ...(visible.club ? ["club"] : []),
            "is_active",
          ],
          records.map((r) => [
            r.seed,
            r.player_id,
            r.name,
            ...(visible.registrationNumber ? [r.registration_number ?? ""] : []),
            ...(visible.rating ? [r.rating ?? ""] : []),
            ...(visible.federation ? [r.federation ?? ""] : []),
            ...(visible.club ? [r.club ?? ""] : []),
            r.is_active,
          ]),
        );
  return file(snapshot.tournament.slug, "players", format, content);
}

export function exportPairings(
  snapshot: PublicTournamentSnapshot,
  format: ExportFormat,
): ExportFile {
  const records = pairingRecords(snapshot);
  const content =
    format === "json"
      ? toJson({ tournament: snapshot.tournament.slug, pairings: records })
      : toCsv(
          [
            "round",
            "board",
            "white",
            "white_registration_number",
            "black",
            "black_registration_number",
            "is_bye",
          ],
          records.map((r) => [
            r.round,
            r.board,
            r.white ?? "",
            r.white_registration_number ?? "",
            r.black ?? "",
            r.black_registration_number ?? "",
            r.is_bye,
          ]),
        );
  return file(snapshot.tournament.slug, "pairings", format, content);
}

export function exportResults(
  snapshot: PublicTournamentSnapshot,
  format: ExportFormat,
): ExportFile {
  const records = resultRecords(snapshot);
  const content =
    format === "json"
      ? toJson({ tournament: snapshot.tournament.slug, results: records })
      : toCsv(
          [
            "round",
            "board",
            "white",
            "white_registration_number",
            "black",
            "black_registration_number",
            "result_code",
            "white_score",
            "black_score",
          ],
          records.map((r) => [
            r.round,
            r.board,
            r.white ?? "",
            r.white_registration_number ?? "",
            r.black ?? "",
            r.black_registration_number ?? "",
            r.result_code ?? "",
            r.white_score ?? "",
            r.black_score ?? "",
          ]),
        );
  return file(snapshot.tournament.slug, "results", format, content);
}

export function exportStandings(
  snapshot: PublicTournamentSnapshot,
  standings: PublicStandings,
  format: ExportFormat,
): ExportFile {
  const report = buildStandingsReport(snapshot, standings);
  const columns = report.columns.map((column) => column.label);
  const rows = report.rows.map((row) => row.map(reportCellText));
  const content =
    format === "json"
      ? toJson({
          tournament: snapshot.tournament.slug,
          rounds_counted: standings.roundsCounted,
          columns,
          standings: rows,
        })
      : toCsv(columns, rows);
  return file(snapshot.tournament.slug, "standings", format, content);
}

export function exportCrossTable(
  snapshot: PublicTournamentSnapshot,
  crossTable: CrossTable,
  format: ExportFormat,
): ExportFile {
  const visible = visibilityOf(snapshot);
  const numbers = registrationNumbersOf(snapshot);
  const records = crossTableRecords(crossTable, numbers, { rating: visible.rating });
  const content =
    format === "json"
      ? toJson({ tournament: snapshot.tournament.slug, cross_table: records })
      : toCsv(
          [
            "name",
            ...(visible.registrationNumber ? ["registration_number"] : []),
            ...(visible.rating ? ["rating"] : []),
            ...crossTable.rounds.map((r) => `R${r}`),
            "total",
          ],
          crossTable.rows.map((row) => [
            row.name,
            ...(visible.registrationNumber ? [numbers.get(row.player_id) ?? ""] : []),
            ...(visible.rating ? [row.rating ?? ""] : []),
            ...row.cells.map((c) => (c.pending ? "" : c.is_bye ? "+" : c.symbol)),
            num(row.score),
          ]),
        );
  return file(snapshot.tournament.slug, "cross-table", format, content);
}

/** Single dispatch point used by the UI so components never branch on dataset. */
export function buildExport(
  dataset: ExportDataset,
  format: ExportFormat,
  input: {
    snapshot: PublicTournamentSnapshot;
    standings: PublicStandings;
    crossTable: CrossTable;
  },
): ExportFile {
  switch (dataset) {
    case "players":
      return exportPlayers(input.snapshot, format);
    case "pairings":
      return exportPairings(input.snapshot, format);
    case "results":
      return exportResults(input.snapshot, format);
    case "standings":
      return exportStandings(input.snapshot, input.standings, format);
    case "cross-table":
      return exportCrossTable(input.snapshot, input.crossTable, format);
  }
}
