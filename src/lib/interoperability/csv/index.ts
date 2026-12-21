/**
 * CSV provider (export only). Emits one file per requested dataset from the
 * canonical document, reusing the shared RFC-4180 serializer.
 */

import { toCsv } from "@/lib/export/csv";
import { CSV_DATASETS } from "../common/types";
import type {
  CanonicalTournament,
  CsvDataset,
  ExportOptions,
  ExportOutcome,
  ImportOutcome,
  InteropFile,
  TournamentFormatProvider,
  ValidationReport,
} from "../common/types";
import { playerIndex, validateCanonical } from "../common/canonical";
import {
  countEntities,
  error,
  exportReport,
  importReport,
  validationReport,
} from "../common/reports";

function formatScore(value: number | null): string {
  if (value === null) return "";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function playersCsv(document: CanonicalTournament): string {
  return toCsv(
    [
      "start_number",
      "name",
      "rating",
      "federation",
      "title",
      "fide_id",
      "birth_date",
      "sex",
      "active",
    ],
    [...document.players]
      .sort((a, b) => a.start_number - b.start_number)
      .map((p) => [
        p.start_number,
        p.name,
        p.rating,
        p.federation ?? "",
        p.title ?? "",
        p.fide_id ?? "",
        p.birth_date ?? "",
        p.sex ?? "",
        p.is_active ? "yes" : "no",
      ]),
  );
}

function standingsCsv(document: CanonicalTournament): string {
  const { byId } = playerIndex(document);
  const keys = document.tournament.tiebreak_order;
  return toCsv(
    ["rank", "name", "rating", "score", ...keys],
    [...document.standings]
      .sort((a, b) => a.rank - b.rank)
      .map((row) => {
        const player = byId.get(row.player_id);
        return [
          row.rank,
          player?.name ?? row.player_id,
          player?.rating ?? "",
          formatScore(row.score),
          ...keys.map((k) => formatScore(row.tiebreaks[k] ?? 0)),
        ];
      }),
  );
}

function pairingsCsv(document: CanonicalTournament, withResults: boolean): string {
  const { byId } = playerIndex(document);
  const headers = ["round", "board", "white", "black"];
  if (withResults) headers.push("result", "white_score");
  const rows: unknown[][] = [];
  for (const round of [...document.rounds].sort((a, b) => a.round_number - b.round_number)) {
    for (const game of [...round.games].sort((a, b) => a.board_number - b.board_number)) {
      if (withResults && game.result_code === null) continue;
      const row: unknown[] = [
        round.round_number,
        game.board_number,
        byId.get(game.white_id)?.name ?? game.white_id,
        game.is_bye ? "BYE" : game.black_id ? (byId.get(game.black_id)?.name ?? game.black_id) : "",
      ];
      if (withResults) row.push(game.result_code ?? "", formatScore(game.white_score));
      rows.push(row);
    }
  }
  return toCsv(headers, rows);
}

function crossTableCsv(document: CanonicalTournament): string {
  const { byId } = playerIndex(document);
  const roundNumbers = [...document.rounds].map((r) => r.round_number).sort((a, b) => a - b);
  const cellFor = new Map<string, string>();
  for (const round of document.rounds) {
    for (const game of round.games) {
      const whiteName = byId.get(game.white_id)?.start_number ?? "?";
      const blackName = game.black_id ? (byId.get(game.black_id)?.start_number ?? "?") : null;
      if (game.is_bye) {
        cellFor.set(
          `${game.white_id}:${round.round_number}`,
          `bye ${formatScore(game.white_score)}`.trim(),
        );
        continue;
      }
      const whiteScore = game.white_score;
      cellFor.set(
        `${game.white_id}:${round.round_number}`,
        `${blackName ?? "?"}w${whiteScore === null ? "" : formatScore(whiteScore)}`,
      );
      if (game.black_id) {
        cellFor.set(
          `${game.black_id}:${round.round_number}`,
          `${whiteName}b${whiteScore === null ? "" : formatScore(1 - whiteScore)}`,
        );
      }
    }
  }
  const scores = new Map(document.standings.map((s) => [s.player_id, s.score]));
  return toCsv(
    ["start_number", "name", "rating", ...roundNumbers.map((r) => `r${r}`), "total"],
    [...document.players]
      .sort((a, b) => a.start_number - b.start_number)
      .map((p) => [
        p.start_number,
        p.name,
        p.rating,
        ...roundNumbers.map((r) => cellFor.get(`${p.id}:${r}`) ?? ""),
        formatScore(scores.get(p.id) ?? null),
      ]),
  );
}

function summaryCsv(document: CanonicalTournament): string {
  const counts = countEntities(document);
  const meta = document.tournament;
  return toCsv(
    ["field", "value"],
    [
      ["name", meta.name],
      ["slug", meta.slug],
      ["status", meta.status],
      ["rounds_declared", meta.num_rounds],
      ["current_round", meta.current_round],
      ["pairing_system", meta.pairing_system],
      ["players", counts.players],
      ["rounds_present", counts.rounds],
      ["games", counts.games],
      ["results", counts.results],
      ["byes", counts.byes],
    ],
  );
}

function datasetFile(
  document: CanonicalTournament,
  dataset: CsvDataset,
  stem: string,
): InteropFile {
  const content = (() => {
    switch (dataset) {
      case "players":
        return playersCsv(document);
      case "standings":
        return standingsCsv(document);
      case "cross-table":
        return crossTableCsv(document);
      case "pairings":
        return pairingsCsv(document, false);
      case "results":
        return pairingsCsv(document, true);
      case "event-summary":
        return summaryCsv(document);
    }
  })();
  return { filename: `${stem}-${dataset}.csv`, mime: "text/csv", content: `${content}\r\n` };
}

export const csvProvider: TournamentFormatProvider = {
  format: "csv",
  label: "CSV tables",
  extension: "csv",
  mime: "text/csv",
  capabilities: { import: false, export: true },

  export(document: CanonicalTournament, options: ExportOptions = {}): ExportOutcome {
    const stem = options.filenameStem ?? document.tournament.slug ?? "tournament";
    const datasets =
      options.datasets && options.datasets.length > 0 ? options.datasets : CSV_DATASETS;
    const files = datasets.map((d) => datasetFile(document, d, stem));
    return {
      files,
      report: exportReport("csv", validateCanonical(document), countEntities(document), files),
    };
  },

  import(text: string): ImportOutcome {
    return {
      document: null,
      report: importReport(
        "csv",
        [
          error(
            "unsupported_operation",
            "CSV is an export-only format; import a TRF or JSON file instead.",
          ),
        ],
        text.length,
      ),
    };
  },

  validate(text: string): ValidationReport {
    return validationReport("csv", [
      error("unsupported_operation", "CSV documents cannot be validated as tournament sources."),
    ]);
  },
};
