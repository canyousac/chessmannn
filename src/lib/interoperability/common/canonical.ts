/**
 * Canonical-document helpers: build one from a public snapshot, feed the
 * unchanged standings / cross-table engines from one, normalize it for
 * round-trip comparison, and validate it semantically.
 */

import type { PublicTournamentSnapshot } from "@/services/public/public.types";
import type { StandingsInput } from "@/services/standings/standings.types";
import type { ResultCode } from "@/services/round/rounds.schema";
import { RESULT_CODES, whiteScoreFor } from "@/services/round/rounds.schema";
import { CANONICAL_FORMAT_VERSION } from "./types";
import type {
  CanonicalGame,
  CanonicalPlayer,
  CanonicalRound,
  CanonicalTournament,
  InteropIssue,
} from "./types";
import { error, warning } from "./reports";

/**
 * Historic rows stored descriptive codes ("white_win") before the enum was
 * introduced. Normalizing here keeps every format on the canonical enum.
 */
const LEGACY_RESULT_ALIASES: Record<string, ResultCode> = {
  white_win: "1-0",
  black_win: "0-1",
  draw: "0.5-0.5",
  white_forfeit: "forfeit_w",
  black_forfeit: "forfeit_b",
  bye: "bye",
  unplayed: "unplayed",
};

export function normalizeResultCode(code: string | null): ResultCode | null {
  if (code === null || code === undefined || code === "") return null;
  if ((RESULT_CODES as readonly string[]).includes(code)) return code as ResultCode;
  return LEGACY_RESULT_ALIASES[code] ?? null;
}

/**
 * Result codes carry the authoritative score; legacy rows that stored a
 * descriptive code instead fall back to the recorded white score.
 */
export function whiteScoreOf(code: ResultCode | null, recorded: number | null): number | null {
  if (recorded !== null && recorded !== undefined) return recorded;
  if (code === null) return null;
  return whiteScoreFor(code);
}

export function snapshotToCanonical(
  snapshot: PublicTournamentSnapshot,
  overrides: Partial<CanonicalTournament["tournament"]> = {},
  exportedAt = snapshot.fetched_at,
): CanonicalTournament {
  const players: CanonicalPlayer[] = snapshot.players.map((p, i) => ({
    id: p.id,
    start_number: p.seed ?? i + 1,
    name: p.name,
    rating: p.rating,
    federation: p.federation,
    title: null,
    fide_id: null,
    birth_date: null,
    sex: null,
    is_active: p.is_active,
  }));

  const rounds: CanonicalRound[] = snapshot.rounds.map((r) => ({
    round_number: r.round_number,
    status: r.status,
    published_at: r.published_at,
    completed_at: r.completed_at,
    is_scored: r.is_scored,
    games: r.pairings
      .filter((p): p is typeof p & { white_player_id: string } => Boolean(p.white_player_id))
      .map((p) => ({
        round_number: r.round_number,
        board_number: p.board_number,
        white_id: p.white_player_id,
        black_id: p.is_bye ? null : p.black_player_id,
        is_bye: p.is_bye,
        result_code: normalizeResultCode(p.result_code),
        white_score: whiteScoreOf(normalizeResultCode(p.result_code), p.white_score),
      })),
  }));

  return {
    format_version: CANONICAL_FORMAT_VERSION,
    tournament: {
      name: snapshot.tournament.name,
      slug: snapshot.tournament.slug,
      num_rounds: snapshot.tournament.num_rounds,
      pairing_system: snapshot.tournament.pairing_system,
      status: snapshot.tournament.status,
      current_round: snapshot.tournament.current_round,
      tiebreak_order: snapshot.tournament.tiebreak_order,
      city: null,
      federation: null,
      start_date: null,
      end_date: null,
      chief_arbiter: null,
      deputy_arbiter: null,
      time_control: null,
      tournament_type: snapshot.tournament.pairing_system,
      ...overrides,
    },
    players,
    rounds,
    standings: snapshot.standings.rows.map((row) => ({
      rank: row.rank,
      player_id: row.player_id,
      score: row.score,
      tiebreaks: Object.fromEntries(
        snapshot.standings.tiebreakOrder.map((k) => [k, row.tiebreaks[k] ?? 0]),
      ),
    })),
    exported_at: exportedAt,
  };
}

/** Adapts a canonical document to the (unchanged) standings engine input. */
export function canonicalToStandingsInput(
  document: CanonicalTournament,
  tiebreakOrder?: string[],
): StandingsInput {
  return {
    players: document.players.map((p) => ({
      id: p.id,
      name: p.name,
      rating: p.rating,
      is_active: p.is_active,
    })),
    rounds: document.rounds.map((r) => ({
      round_number: r.round_number,
      is_scored: r.is_scored,
      pairings: r.games.map((g) => ({
        white_player_id: g.white_id,
        black_player_id: g.black_id,
        is_bye: g.is_bye,
        result_code: g.result_code,
      })),
    })),
    tiebreakOrder: (tiebreakOrder ??
      document.tournament.tiebreak_order) as StandingsInput["tiebreakOrder"],
  };
}

/**
 * Deterministic view used by round-trip assertions: board numbers are dense
 * 1..N per round and timestamps/derived standings are dropped, because plain
 * TRF has no field for any of them (see known limitations).
 */
export function normalizeForComparison(document: CanonicalTournament) {
  return {
    tournament: {
      name: document.tournament.name,
      num_rounds: document.tournament.num_rounds,
      tiebreak_order: document.tournament.tiebreak_order,
    },
    players: [...document.players]
      .sort((a, b) => a.start_number - b.start_number)
      .map((p) => ({
        start_number: p.start_number,
        name: p.name,
        rating: p.rating,
        federation: p.federation,
        is_active: p.is_active,
      })),
    rounds: [...document.rounds]
      .sort((a, b) => a.round_number - b.round_number)
      .map((r) => ({
        round_number: r.round_number,
        games: [...r.games]
          .sort((a, b) => a.board_number - b.board_number)
          .map((g) => ({
            board_number: g.board_number,
            white: startNumberOf(document, g.white_id),
            black: g.black_id ? startNumberOf(document, g.black_id) : null,
            is_bye: g.is_bye,
            result_code: g.result_code,
            white_score: g.white_score,
          })),
      })),
  };
}

export function startNumberOf(document: CanonicalTournament, playerId: string): number | null {
  return document.players.find((p) => p.id === playerId)?.start_number ?? null;
}

export function playerIndex(document: CanonicalTournament) {
  const byId = new Map<string, CanonicalPlayer>();
  const byStart = new Map<number, CanonicalPlayer>();
  for (const p of document.players) {
    byId.set(p.id, p);
    byStart.set(p.start_number, p);
  }
  return { byId, byStart };
}

/* ------------------------------------------------------------------ */
/* Semantic validation — format independent                             */
/* ------------------------------------------------------------------ */

const LEGAL_RESULT_CODES = new Set<string>([
  "1-0",
  "0-1",
  "0.5-0.5",
  "bye",
  "forfeit_w",
  "forfeit_b",
  "unplayed",
]);

/**
 * Checks that hold for any source format: required fields, rating sanity,
 * unique player ids and start numbers, round consistency, legal results and
 * no duplicate pairings.
 */
export function validateCanonical(document: CanonicalTournament): InteropIssue[] {
  const issues: InteropIssue[] = [];
  const meta = document.tournament;

  if (!meta.name || !meta.name.trim()) {
    issues.push(
      error("missing_field", "Tournament name is required.", { field: "tournament.name" }),
    );
  }
  if (!Number.isInteger(meta.num_rounds) || meta.num_rounds < 1 || meta.num_rounds > 50) {
    issues.push(
      error("invalid_round_count", `Number of rounds must be 1..50 (got ${meta.num_rounds}).`, {
        field: "tournament.num_rounds",
      }),
    );
  }
  if (document.players.length === 0) {
    issues.push(error("no_players", "The document contains no players.", { field: "players" }));
  }

  const seenIds = new Set<string>();
  const seenStarts = new Set<number>();
  const seenNames = new Map<string, number>();
  for (const p of document.players) {
    if (!p.id)
      issues.push(
        error("missing_field", "A player is missing an identifier.", { field: "players.id" }),
      );
    else if (seenIds.has(p.id)) {
      issues.push(error("duplicate_player", `Duplicate player id "${p.id}".`, { subject: p.id }));
    }
    seenIds.add(p.id);

    if (!Number.isInteger(p.start_number) || p.start_number < 1) {
      issues.push(
        error("invalid_start_number", `Player "${p.name}" has an invalid start number.`, {
          subject: String(p.start_number),
        }),
      );
    } else if (seenStarts.has(p.start_number)) {
      issues.push(
        error("duplicate_start_number", `Start number ${p.start_number} is used more than once.`, {
          subject: String(p.start_number),
        }),
      );
    }
    seenStarts.add(p.start_number);

    if (!p.name || !p.name.trim()) {
      issues.push(
        error("missing_field", `Player ${p.start_number} has no name.`, { field: "players.name" }),
      );
    }
    if (!Number.isFinite(p.rating) || p.rating < 0 || p.rating > 4000) {
      issues.push(
        error("invalid_rating", `Player "${p.name}" has an invalid rating (${p.rating}).`, {
          subject: p.id,
          field: "players.rating",
        }),
      );
    }
    if (p.federation && !/^[A-Za-z]{3}$/.test(p.federation)) {
      issues.push(
        warning("unknown_federation", `Federation code "${p.federation}" is not a 3-letter code.`, {
          subject: p.id,
        }),
      );
    }
    const key = p.name.trim().toLowerCase();
    seenNames.set(key, (seenNames.get(key) ?? 0) + 1);
  }
  for (const [name, count] of seenNames) {
    if (count > 1) {
      issues.push(warning("duplicate_player_name", `${count} players share the name "${name}".`));
    }
  }

  const roundNumbers = new Set<number>();
  const metPairs = new Map<string, number[]>();
  for (const round of document.rounds) {
    if (roundNumbers.has(round.round_number)) {
      issues.push(
        error("duplicate_round", `Round ${round.round_number} appears more than once.`, {
          subject: String(round.round_number),
        }),
      );
    }
    roundNumbers.add(round.round_number);
    if (round.round_number < 1 || round.round_number > meta.num_rounds) {
      issues.push(
        error(
          "round_out_of_range",
          `Round ${round.round_number} is outside the declared ${meta.num_rounds}-round schedule.`,
          { subject: String(round.round_number) },
        ),
      );
    }

    const seated = new Set<string>();
    const boards = new Set<number>();
    for (const game of round.games) {
      if (boards.has(game.board_number)) {
        issues.push(
          error(
            "duplicate_board",
            `Round ${round.round_number} board ${game.board_number} is listed twice.`,
            { subject: String(game.board_number) },
          ),
        );
      }
      boards.add(game.board_number);

      for (const id of [game.white_id, game.black_id]) {
        if (!id) continue;
        if (!seenIds.has(id)) {
          issues.push(
            error(
              "unknown_player",
              `Round ${round.round_number} references unknown player "${id}".`,
              {
                subject: id,
              },
            ),
          );
        }
        if (seated.has(id)) {
          issues.push(
            error(
              "player_paired_twice",
              `A player is seated twice in round ${round.round_number}.`,
              {
                subject: id,
              },
            ),
          );
        }
        seated.add(id);
      }

      if (game.is_bye && game.black_id) {
        issues.push(
          error("illegal_bye", `Round ${round.round_number} has a bye with a black player.`, {
            subject: game.white_id,
          }),
        );
      }
      if (!game.is_bye && !game.black_id) {
        issues.push(
          error(
            "incomplete_pairing",
            `Round ${round.round_number} board ${game.board_number} has no black player.`,
          ),
        );
      }
      if (game.white_id === game.black_id) {
        issues.push(
          error("self_pairing", `Round ${round.round_number} pairs a player against themselves.`, {
            subject: game.white_id,
          }),
        );
      }
      if (game.result_code !== null && !LEGAL_RESULT_CODES.has(game.result_code)) {
        issues.push(
          error("illegal_result", `Unknown result code "${game.result_code}".`, {
            subject: game.result_code,
          }),
        );
      }
      if (game.result_code !== null && game.white_score === null) {
        issues.push(
          warning(
            "missing_score",
            `Round ${round.round_number} board ${game.board_number} has a code but no score.`,
          ),
        );
      }

      if (!game.is_bye && game.black_id) {
        const pair = [game.white_id, game.black_id].sort().join("|");
        const rounds = metPairs.get(pair) ?? [];
        rounds.push(round.round_number);
        metPairs.set(pair, rounds);
      }
    }
  }

  for (const [pair, rounds] of metPairs) {
    if (rounds.length > 1) {
      const [a, b] = pair.split("|");
      issues.push(
        warning("duplicate_pairing", `Players ${a} and ${b} meet in rounds ${rounds.join(", ")}.`, {
          subject: pair,
        }),
      );
    }
  }

  return issues;
}
