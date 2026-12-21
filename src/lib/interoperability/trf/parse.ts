/**
 * TRF parsing. Tolerant of foreign files (missing extensions, short lines,
 * unknown data identification numbers) but strict about anything that would
 * change the meaning of a game: colours, opponent symmetry and results.
 */

import type { ResultCode } from "@/services/round/rounds.schema";
import { CANONICAL_FORMAT_VERSION } from "../common/types";
import type {
  CanonicalGame,
  CanonicalPlayer,
  CanonicalRound,
  CanonicalStandingRow,
  CanonicalTournament,
  CanonicalTournamentMeta,
  InteropIssue,
} from "../common/types";
import { error, warning } from "../common/reports";
import {
  TRF_EXT_CODES,
  TRF_META_CODES,
  TRF_PLAYER_CODE,
  TRF_PLAYER_SPANS,
  TRF_RESULTS,
  TRF_ROUND_START,
  TRF_ROUND_WIDTH,
  isKnownResultChar,
  readSpan,
  roundSpan,
} from "./spec";

interface RawEntry {
  round: number;
  opponent: number;
  color: string;
  result: string;
}

interface RawPlayer {
  line: number;
  startNumber: number;
  name: string;
  rating: number;
  federation: string | null;
  title: string | null;
  fideId: string | null;
  birthDate: string | null;
  sex: "m" | "f" | null;
  points: number | null;
  rank: number | null;
  entries: RawEntry[];
}

function parseNumber(value: string): number | null {
  if (!value) return null;
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** [white char, black char] -> canonical result. */
export function toResultCode(whiteChar: string, blackChar: string): ResultCode | null {
  const w = TRF_RESULTS[whiteChar];
  const b = TRF_RESULTS[blackChar];
  if (!w || !b) return null;
  if (w.score === null && b.score === null) return null;
  if (w.forfeit || b.forfeit) {
    if ((w.score ?? 0) > (b.score ?? 0)) return "forfeit_b";
    if ((w.score ?? 0) < (b.score ?? 0)) return "forfeit_w";
    return "unplayed";
  }
  if (w.score === 0.5) return "0.5-0.5";
  if ((w.score ?? 0) >= 1) return "1-0";
  return "0-1";
}

function whiteScoreOfCode(code: ResultCode | null, whiteChar: string): number | null {
  if (code === null) return null;
  const w = TRF_RESULTS[whiteChar];
  return w?.score ?? null;
}

function parsePlayerLine(line: string, lineNo: number, issues: InteropIssue[]): RawPlayer | null {
  const startNumber = parseNumber(readSpan(line, TRF_PLAYER_SPANS.startNumber));
  const name = readSpan(line, TRF_PLAYER_SPANS.name);
  if (startNumber === null || !Number.isInteger(startNumber) || startNumber < 1) {
    issues.push(
      error("invalid_start_number", "Player line has no usable starting rank number.", {
        line: lineNo,
      }),
    );
    return null;
  }
  if (!name) {
    issues.push(
      error("missing_field", `Player ${startNumber} has no name.`, { line: lineNo, field: "name" }),
    );
  }
  const ratingRaw = readSpan(line, TRF_PLAYER_SPANS.rating);
  const rating = parseNumber(ratingRaw);
  if (ratingRaw && rating === null) {
    issues.push(
      warning("invalid_rating", `Player ${startNumber} has an unreadable rating "${ratingRaw}".`, {
        line: lineNo,
      }),
    );
  }
  const sexRaw = readSpan(line, TRF_PLAYER_SPANS.sex).toLowerCase();
  const federation = readSpan(line, TRF_PLAYER_SPANS.federation) || null;

  const entries: RawEntry[] = [];
  for (let r = 0; TRF_ROUND_START + r * TRF_ROUND_WIDTH <= line.length + TRF_ROUND_WIDTH; r++) {
    const spans = roundSpan(r);
    if (spans.opponent[0] > line.length) break;
    const opponentRaw = readSpan(line, spans.opponent);
    const color = (readSpan(line, spans.color) || "-").toLowerCase();
    const result = line.slice(spans.result[0] - 1, spans.result[1]) || " ";
    const opponent = opponentRaw === "" ? 0 : (parseNumber(opponentRaw) ?? -1);
    if (opponent < 0) {
      issues.push(
        error(
          "invalid_opponent",
          `Player ${startNumber} round ${r + 1} has an unreadable opponent "${opponentRaw}".`,
          {
            line: lineNo,
          },
        ),
      );
      continue;
    }
    if (opponent === 0 && result.trim() === "") continue; // not paired that round
    if (!isKnownResultChar(result)) {
      issues.push(
        error(
          "illegal_result",
          `Player ${startNumber} round ${r + 1} has unknown result character "${result}".`,
          {
            line: lineNo,
          },
        ),
      );
      continue;
    }
    entries.push({ round: r + 1, opponent, color, result });
  }

  return {
    line: lineNo,
    startNumber,
    name,
    rating: rating ?? 0,
    federation,
    title: readSpan(line, TRF_PLAYER_SPANS.title) || null,
    fideId: readSpan(line, TRF_PLAYER_SPANS.fideId) || null,
    birthDate: readSpan(line, TRF_PLAYER_SPANS.birthDate) || null,
    sex: sexRaw === "m" || sexRaw === "f" ? sexRaw : null,
    points: parseNumber(readSpan(line, TRF_PLAYER_SPANS.points)),
    rank: parseNumber(readSpan(line, TRF_PLAYER_SPANS.rank)),
    entries,
  };
}

export interface TrfParseResult {
  document: CanonicalTournament | null;
  issues: InteropIssue[];
}

export function parseTrf(text: string): TrfParseResult {
  const issues: InteropIssue[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");

  const metaValues = new Map<string, string>();
  const rawPlayers: RawPlayer[] = [];
  const idByStart = new Map<number, string>();
  const boards = new Map<string, number>(); // `${round}:${whiteStart}:${blackStart}` -> board
  const roundState = new Map<
    number,
    {
      status: CanonicalRound["status"];
      is_scored: boolean;
      published_at: string | null;
      completed_at: string | null;
    }
  >();
  let tiebreakOrder: string[] = [];
  const tiebreakValues = new Map<number, number[]>();
  const extMeta = new Map<string, string>();

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim()) return;
    const code = line.slice(0, 3).trim().toUpperCase();

    if (code === TRF_PLAYER_CODE) {
      const player = parsePlayerLine(rawLine, lineNo, issues);
      if (player) rawPlayers.push(player);
      return;
    }

    const payload = line.slice(3).trim();
    switch (code) {
      case TRF_EXT_CODES.playerId: {
        const [start, ...rest] = payload.split(/\s+/);
        const n = parseNumber(start ?? "");
        if (n !== null && rest.length > 0) idByStart.set(n, rest.join(" "));
        return;
      }
      case TRF_EXT_CODES.board: {
        const [round, board, white, black] = payload.split(/\s+/).map((v) => parseNumber(v));
        if (round !== null && board !== null && white !== null) {
          boards.set(`${round}:${white}:${black ?? 0}`, board);
        }
        return;
      }
      case TRF_EXT_CODES.roundState: {
        const [round, status, scored, published, completed] = payload.split(/\s+/);
        const n = parseNumber(round ?? "");
        if (n !== null) {
          roundState.set(n, {
            status: (status as CanonicalRound["status"]) ?? "completed",
            is_scored: scored === "1",
            published_at: published && published !== "-" ? published : null,
            completed_at: completed && completed !== "-" ? completed : null,
          });
        }
        return;
      }
      case TRF_EXT_CODES.tiebreakOrder:
        tiebreakOrder = payload.split(/\s+/).filter(Boolean);
        return;
      case TRF_EXT_CODES.tiebreakValues: {
        const parts = payload.split(/\s+/);
        const start = parseNumber(parts[0] ?? "");
        if (start !== null)
          tiebreakValues.set(
            start,
            parts.slice(1).map((v) => parseNumber(v) ?? 0),
          );
        return;
      }
      case TRF_EXT_CODES.meta: {
        for (const pair of payload.split(/\s+/)) {
          const eq = pair.indexOf("=");
          if (eq > 0) extMeta.set(pair.slice(0, eq), pair.slice(eq + 1));
        }
        return;
      }
      default:
        if (/^\d{3}$/.test(code) || code.startsWith("XX")) metaValues.set(code, payload);
        else
          issues.push(
            warning("unknown_code", `Ignored unrecognised data identification number "${code}".`, {
              line: lineNo,
            }),
          );
    }
  });

  if (rawPlayers.length === 0) {
    issues.push(error("no_players", "No `001` player lines were found in the document."));
    return { document: null, issues };
  }

  const players: CanonicalPlayer[] = rawPlayers.map((p) => ({
    id: idByStart.get(p.startNumber) ?? `trf-${p.startNumber}`,
    start_number: p.startNumber,
    name: p.name,
    rating: p.rating,
    federation: p.federation,
    title: p.title,
    fide_id: p.fideId,
    birth_date: p.birthDate,
    sex: p.sex,
    is_active: true,
  }));
  const idOf = new Map(players.map((p) => [p.start_number, p.id]));
  const byStart = new Map(rawPlayers.map((p) => [p.startNumber, p]));

  const observedRounds = new Set<number>();
  for (const p of rawPlayers) for (const e of p.entries) observedRounds.add(e.round);
  const declaredRounds = parseNumber(metaValues.get(TRF_EXT_CODES.rounds) ?? "");
  const maxObserved = observedRounds.size > 0 ? Math.max(...observedRounds) : 1;
  const numRounds = declaredRounds && declaredRounds >= maxObserved ? declaredRounds : maxObserved;
  if (declaredRounds !== null && declaredRounds < maxObserved) {
    issues.push(
      warning(
        "round_count_mismatch",
        `Header declares ${declaredRounds} rounds but player lines contain ${maxObserved}; using ${maxObserved}.`,
      ),
    );
  }

  const gamesByRound = new Map<number, CanonicalGame[]>();
  const handled = new Set<string>();

  for (const roundNumber of [...observedRounds].sort((a, b) => a - b)) {
    const games: CanonicalGame[] = [];
    for (const p of rawPlayers) {
      const entry = p.entries.find((e) => e.round === roundNumber);
      if (!entry) continue;
      const semantics = TRF_RESULTS[entry.result];

      if (entry.opponent === 0) {
        const key = `${roundNumber}:bye:${p.startNumber}`;
        if (handled.has(key)) continue;
        handled.add(key);
        const score = semantics?.score ?? null;
        if (score !== null && score !== 1 && score !== 0.5 && score !== 0) {
          issues.push(
            warning(
              "unusual_bye",
              `Player ${p.startNumber} has an unusual bye value in round ${roundNumber}.`,
            ),
          );
        }
        games.push({
          round_number: roundNumber,
          board_number: boards.get(`${roundNumber}:${p.startNumber}:0`) ?? 0,
          white_id: idOf.get(p.startNumber)!,
          black_id: null,
          is_bye: true,
          result_code: score === 1 ? "bye" : score === null ? null : "unplayed",
          white_score: score,
        });
        continue;
      }

      const opponent = byStart.get(entry.opponent);
      if (!opponent) {
        issues.push(
          error(
            "unknown_player",
            `Player ${p.startNumber} round ${roundNumber} references unlisted opponent ${entry.opponent}.`,
            {
              line: p.line,
            },
          ),
        );
        continue;
      }
      const mirror = opponent.entries.find((e) => e.round === roundNumber);
      if (!mirror || mirror.opponent !== p.startNumber) {
        issues.push(
          error(
            "asymmetric_pairing",
            `Round ${roundNumber}: player ${p.startNumber} lists opponent ${entry.opponent}, which does not reciprocate.`,
            { line: p.line },
          ),
        );
        continue;
      }
      const key = `${roundNumber}:${Math.min(p.startNumber, entry.opponent)}:${Math.max(p.startNumber, entry.opponent)}`;
      if (handled.has(key)) continue;
      handled.add(key);

      if (entry.color === mirror.color) {
        issues.push(
          error(
            "colour_conflict",
            `Round ${roundNumber}: players ${p.startNumber} and ${entry.opponent} both have colour "${entry.color}".`,
            {
              line: p.line,
            },
          ),
        );
        continue;
      }
      const whiteRaw = entry.color === "w" ? p : mirror.color === "w" ? opponent : null;
      if (!whiteRaw) {
        issues.push(
          error(
            "missing_colour",
            `Round ${roundNumber}: no colour recorded for the game between ${p.startNumber} and ${entry.opponent}.`,
            {
              line: p.line,
            },
          ),
        );
        continue;
      }
      const blackRaw = whiteRaw === p ? opponent : p;
      const whiteEntry = whiteRaw === p ? entry : mirror;
      const blackEntry = whiteRaw === p ? mirror : entry;
      const code = toResultCode(whiteEntry.result, blackEntry.result);
      const whiteSem = TRF_RESULTS[whiteEntry.result];
      const blackSem = TRF_RESULTS[blackEntry.result];
      if (whiteSem && blackSem && whiteSem.score !== null && blackSem.score !== null) {
        const total = whiteSem.score + blackSem.score;
        if (total !== 1 && !(whiteSem.forfeit || blackSem.forfeit)) {
          issues.push(
            warning(
              "inconsistent_result",
              `Round ${roundNumber} board between ${whiteRaw.startNumber} and ${blackRaw.startNumber} scores ${total}.`,
            ),
          );
        }
      }
      games.push({
        round_number: roundNumber,
        board_number:
          boards.get(`${roundNumber}:${whiteRaw.startNumber}:${blackRaw.startNumber}`) ?? 0,
        white_id: idOf.get(whiteRaw.startNumber)!,
        black_id: idOf.get(blackRaw.startNumber)!,
        is_bye: false,
        result_code: code,
        white_score: whiteScoreOfCode(code, whiteEntry.result),
      });
    }
    gamesByRound.set(roundNumber, games);
  }

  // Dense 1..N board numbering: real boards win, missing ones fill the gaps.
  const rounds: CanonicalRound[] = [...gamesByRound.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([roundNumber, games]) => {
      const known = games
        .filter((g) => g.board_number > 0)
        .sort((a, b) => a.board_number - b.board_number);
      const unknown = games.filter((g) => g.board_number === 0);
      const ordered = [...known, ...unknown];
      ordered.forEach((g, i) => {
        g.board_number = i + 1;
      });
      const state = roundState.get(roundNumber);
      return {
        round_number: roundNumber,
        status: state?.status ?? "completed",
        published_at: state?.published_at ?? null,
        completed_at: state?.completed_at ?? null,
        is_scored: state ? state.is_scored : true,
        games: ordered,
      };
    });

  const standings: CanonicalStandingRow[] = rawPlayers
    .filter((p) => p.points !== null)
    .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER))
    .map((p, i) => {
      const values = tiebreakValues.get(p.startNumber) ?? [];
      return {
        rank: p.rank ?? i + 1,
        player_id: idOf.get(p.startNumber)!,
        score: p.points ?? 0,
        tiebreaks: Object.fromEntries(tiebreakOrder.map((k, j) => [k, values[j] ?? 0])),
      };
    });

  const meta: CanonicalTournamentMeta = {
    name: metaValues.get(TRF_META_CODES.name) ?? "Imported tournament",
    slug: extMeta.get("slug") ?? "",
    num_rounds: numRounds,
    pairing_system: extMeta.get("pairing_system") ?? "manual",
    status: extMeta.get("status") ?? "running",
    current_round: parseNumber(extMeta.get("current_round") ?? "") ?? maxObserved,
    tiebreak_order: tiebreakOrder,
    city: metaValues.get(TRF_META_CODES.city) ?? null,
    federation: metaValues.get(TRF_META_CODES.federation) ?? null,
    start_date: metaValues.get(TRF_META_CODES.startDate) ?? null,
    end_date: metaValues.get(TRF_META_CODES.endDate) ?? null,
    chief_arbiter: metaValues.get(TRF_META_CODES.chiefArbiter) ?? null,
    deputy_arbiter: metaValues.get(TRF_META_CODES.deputyArbiter) ?? null,
    time_control: metaValues.get(TRF_META_CODES.timeControl) ?? null,
    tournament_type: metaValues.get(TRF_META_CODES.type) ?? null,
  };
  if (!metaValues.has(TRF_META_CODES.name)) {
    issues.push(warning("missing_field", "The document has no `012` tournament name line."));
  }

  const declaredPlayers = parseNumber(metaValues.get(TRF_META_CODES.playerCount) ?? "");
  if (declaredPlayers !== null && declaredPlayers !== players.length) {
    issues.push(
      warning(
        "player_count_mismatch",
        `Header declares ${declaredPlayers} players but ${players.length} lines were read.`,
      ),
    );
  }

  return {
    document: {
      format_version: CANONICAL_FORMAT_VERSION,
      tournament: meta,
      players,
      rounds,
      standings,
      exported_at: new Date(0).toISOString(),
    },
    issues,
  };
}
