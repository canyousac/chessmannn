/**
 * TRF serialization. Emits a standards-compliant FIDE TRF plus `XX*`
 * extension lines (ignored by other software) that make the export lossless
 * for Gambit's own re-import.
 */

import type { CanonicalGame, CanonicalTournament, InteropIssue } from "../common/types";
import { playerIndex } from "../common/canonical";
import { warning } from "../common/reports";
import {
  TRF_EXT_CODES,
  TRF_META_CODES,
  TRF_PLAYER_CODE,
  TRF_PLAYER_SPANS,
  blankLine,
  finishLine,
  formatPoints,
  TRF_ROUND_START,
  TRF_ROUND_WIDTH,
  roundSpan,
  writeSpan,
} from "./spec";

/** Per-round entry from one player's point of view. */
interface PlayerRoundEntry {
  opponent: number;
  color: "w" | "b" | "-";
  result: string;
}

/** Result characters for [white seat, black seat]. */
export function resultChars(game: CanonicalGame): [string, string] {
  if (game.is_bye) {
    const score = game.white_score;
    if (score === null) return ["U", " "];
    if (score >= 1) return ["+", " "];
    if (score === 0.5) return ["H", " "];
    return ["-", " "];
  }
  if (game.result_code === "forfeit_w") return ["-", "+"];
  if (game.result_code === "forfeit_b") return ["+", "-"];
  if (game.white_score === null) return [" ", " "];
  if (game.white_score >= 1) return ["1", "0"];
  if (game.white_score === 0.5) return ["=", "="];
  return ["0", "1"];
}

function scoreFromGames(document: CanonicalTournament, playerId: string): number {
  let total = 0;
  for (const round of document.rounds) {
    if (!round.is_scored) continue;
    for (const game of round.games) {
      if (game.white_score === null) continue;
      if (game.white_id === playerId) total += game.white_score;
      else if (game.black_id === playerId) total += 1 - game.white_score;
    }
  }
  return total;
}

export function serializeTrf(document: CanonicalTournament): {
  content: string;
  issues: InteropIssue[];
} {
  const issues: InteropIssue[] = [];
  const { byId } = playerIndex(document);
  const meta = document.tournament;
  const players = [...document.players].sort((a, b) => a.start_number - b.start_number);
  const rounds = [...document.rounds].sort((a, b) => a.round_number - b.round_number);
  const maxRound = Math.max(meta.num_rounds, ...rounds.map((r) => r.round_number), 1);

  // player id -> round number -> entry
  const entries = new Map<string, Map<number, PlayerRoundEntry>>();
  for (const p of players) entries.set(p.id, new Map());

  for (const round of rounds) {
    for (const game of round.games) {
      const [whiteChar, blackChar] = resultChars(game);
      const white = byId.get(game.white_id);
      if (!white) {
        issues.push(
          warning(
            "unknown_player",
            `Round ${round.round_number} references unlisted player "${game.white_id}".`,
          ),
        );
        continue;
      }
      const black = game.black_id ? byId.get(game.black_id) : null;
      entries.get(white.id)?.set(round.round_number, {
        opponent: black ? black.start_number : 0,
        color: game.is_bye ? "-" : "w",
        result: whiteChar,
      });
      if (black) {
        entries.get(black.id)?.set(round.round_number, {
          opponent: white.start_number,
          color: "b",
          result: blackChar,
        });
      }
    }
  }

  const standingsByPlayer = new Map(document.standings.map((s) => [s.player_id, s]));
  const ratedCount = players.filter((p) => p.rating > 0).length;

  const lines: string[] = [];
  const metaLine = (code: string, value: string | number | null) => {
    if (value === null || value === "") return;
    lines.push(`${code} ${String(value)}`);
  };

  metaLine(TRF_META_CODES.name, meta.name);
  metaLine(TRF_META_CODES.city, meta.city);
  metaLine(TRF_META_CODES.federation, meta.federation);
  metaLine(TRF_META_CODES.startDate, meta.start_date);
  metaLine(TRF_META_CODES.endDate, meta.end_date);
  metaLine(TRF_META_CODES.playerCount, players.length);
  metaLine(TRF_META_CODES.ratedCount, ratedCount);
  metaLine(TRF_META_CODES.teamCount, 0);
  metaLine(TRF_META_CODES.type, meta.tournament_type ?? meta.pairing_system);
  metaLine(TRF_META_CODES.chiefArbiter, meta.chief_arbiter);
  metaLine(TRF_META_CODES.deputyArbiter, meta.deputy_arbiter);
  metaLine(TRF_META_CODES.timeControl, meta.time_control);
  metaLine(TRF_EXT_CODES.rounds, maxRound);
  metaLine(TRF_EXT_CODES.colorRank, "white1");

  // Gambit extensions: internal ids, lifecycle, boards and tie-breaks.
  metaLine(
    TRF_EXT_CODES.meta,
    `slug=${meta.slug} status=${meta.status} current_round=${meta.current_round} pairing_system=${meta.pairing_system}`,
  );
  for (const p of players) lines.push(`${TRF_EXT_CODES.playerId} ${p.start_number} ${p.id}`);
  for (const round of rounds) {
    lines.push(
      `${TRF_EXT_CODES.roundState} ${round.round_number} ${round.status} ${round.is_scored ? 1 : 0} ` +
        `${round.published_at ?? "-"} ${round.completed_at ?? "-"}`,
    );
    for (const game of round.games) {
      const white = byId.get(game.white_id);
      if (!white) continue;
      const black = game.black_id ? byId.get(game.black_id) : null;
      lines.push(
        `${TRF_EXT_CODES.board} ${round.round_number} ${game.board_number} ${white.start_number} ${
          black ? black.start_number : 0
        }`,
      );
    }
  }
  if (meta.tiebreak_order.length > 0) {
    lines.push(`${TRF_EXT_CODES.tiebreakOrder} ${meta.tiebreak_order.join(" ")}`);
    for (const p of players) {
      const row = standingsByPlayer.get(p.id);
      if (!row) continue;
      const values = meta.tiebreak_order.map((k) => String(row.tiebreaks[k] ?? 0));
      lines.push(`${TRF_EXT_CODES.tiebreakValues} ${p.start_number} ${values.join(" ")}`);
    }
  }

  for (const p of players) {
    const buffer = blankLine(TRF_ROUND_START - 1 + maxRound * TRF_ROUND_WIDTH);
    writeSpan(buffer, TRF_PLAYER_SPANS.code, TRF_PLAYER_CODE);
    writeSpan(buffer, TRF_PLAYER_SPANS.startNumber, String(p.start_number), "right");
    writeSpan(buffer, TRF_PLAYER_SPANS.sex, p.sex ?? "");
    writeSpan(buffer, TRF_PLAYER_SPANS.title, p.title ?? "");
    writeSpan(buffer, TRF_PLAYER_SPANS.name, p.name);
    writeSpan(
      buffer,
      TRF_PLAYER_SPANS.rating,
      p.rating > 0 ? String(Math.round(p.rating)) : "0",
      "right",
    );
    writeSpan(buffer, TRF_PLAYER_SPANS.federation, p.federation ?? "");
    writeSpan(buffer, TRF_PLAYER_SPANS.fideId, p.fide_id ?? "");
    writeSpan(buffer, TRF_PLAYER_SPANS.birthDate, p.birth_date ?? "");

    const standing = standingsByPlayer.get(p.id);
    const points = standing ? standing.score : scoreFromGames(document, p.id);
    writeSpan(buffer, TRF_PLAYER_SPANS.points, formatPoints(points), "right");
    writeSpan(buffer, TRF_PLAYER_SPANS.rank, standing ? String(standing.rank) : "", "right");

    const playerEntries = entries.get(p.id);
    for (let r = 0; r < maxRound; r++) {
      const entry = playerEntries?.get(r + 1);
      const spans = roundSpan(r);
      const opponent = entry ? entry.opponent : 0;
      writeSpan(buffer, spans.opponent, String(opponent).padStart(4, "0"), "right");
      writeSpan(buffer, spans.color, entry ? entry.color : "-");
      writeSpan(buffer, spans.result, entry ? entry.result : " ");
    }

    lines.push(finishLine(buffer));
  }

  return { content: `${lines.join("\n")}\n`, issues };
}
