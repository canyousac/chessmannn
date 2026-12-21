// ChessManager AI — Phase 4 public tournament tools (server-only, read-only).
//
// Security model:
// - Exactly six allowlisted tools. Unknown names never execute.
// - No tool schema accepts a tournament id; every tool is bound to the trusted,
//   validated page context by the server.
// - Data comes only from the same public snapshot the public pages use
//   (anon RLS + visibility + published-round rules). Tool results are
//   purpose-built DTOs; raw rows never reach the model.

import { z } from "zod";

import { whiteScoreFor, type ResultCode } from "@/services/round/rounds.schema";

import type {
  PublicTournamentResult,
  PublicTournamentSnapshot,
} from "@/services/public/public.types";

export const AI_TOOL_NAMES = [
  "get_public_tournament",
  "get_public_standings",
  "get_public_pairings",
  "get_public_players",
  "get_public_rounds",
  "get_public_results",
] as const;
export type AIToolName = (typeof AI_TOOL_NAMES)[number];

export const TOOL_UNAVAILABLE = "The requested tournament information is temporarily unavailable.";
export const TOOL_NOT_PUBLIC = "This tournament's information is not publicly available.";

const roundArg = z.number().int().min(1).max(99);
const textArg = z.string().trim().min(1).max(80);

/** Strict argument schemas. `.strict()` rejects any extra key, e.g. tournamentId. */
const ARG_SCHEMAS: Record<AIToolName, z.ZodTypeAny> = {
  get_public_tournament: z.object({}).strict(),
  get_public_standings: z
    .object({ playerName: textArg.optional(), limit: z.number().int().min(1).max(200).optional() })
    .strict(),
  get_public_pairings: z
    .object({ roundNumber: roundArg.optional(), playerName: textArg.optional() })
    .strict(),
  get_public_players: z.object({ search: textArg.optional() }).strict(),
  get_public_rounds: z.object({}).strict(),
  get_public_results: z
    .object({ roundNumber: roundArg.optional(), playerName: textArg.optional() })
    .strict(),
};

const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  additionalProperties: false,
});
const round = {
  type: "integer",
  minimum: 1,
  description: "Round number. Omit for the current/latest public round.",
};
const player = {
  type: "string",
  description: "Optional player name (or part of it) to filter by.",
};

/** OpenRouter (OpenAI-compatible) tool definitions. No tournamentId anywhere. */
export const AI_TOOL_DEFINITIONS = [
  {
    name: "get_public_tournament",
    description:
      "Public facts about the tournament the visitor is viewing: name, status, rounds, pairing system, event, description, player count.",
    parameters: obj({}),
  },
  {
    name: "get_public_standings",
    description:
      "Current public standings exactly as on the standings page: rank, name, points, W/D/L, tiebreaks. Use for leader, ranks, points, top N, undefeated.",
    parameters: obj({
      playerName: player,
      limit: { type: "integer", minimum: 1, maximum: 200, description: "Max rows (default all)." },
    }),
  },
  {
    name: "get_public_pairings",
    description:
      "Published pairings for a round: board, white, black, result if any. Use for boards, opponents, colours, who plays next.",
    parameters: obj({ roundNumber: round, playerName: player }),
  },
  {
    name: "get_public_players",
    description:
      "Public player list as on the Players page (name, rating, federation, club, registration number). Use for player counts, whether someone is playing, top-rated.",
    parameters: obj({ search: { type: "string", description: "Optional name search." } }),
  },
  {
    name: "get_public_rounds",
    description:
      "Public round information: total rounds, current round, each round's status (paired, in progress, completed) and the next round.",
    parameters: obj({}),
  },
  {
    name: "get_public_results",
    description:
      "Published game results for scored rounds. Use for what happened in a round, a player's result, who won on a board, head-to-head.",
    parameters: obj({ roundNumber: round, playerName: player }),
  },
].map((fn) => ({ type: "function" as const, function: fn }));

export type SnapshotLoader = (tournamentId: string) => Promise<PublicTournamentResult>;

type PublicPairingRow = PublicTournamentSnapshot["rounds"][number]["pairings"][number];

/**
 * Server-normalized game outcome derived from the authoritative result code
 * via the shared whiteScoreFor rule, so the model never infers 1-0 vs 0-1.
 * Byes and unplayed games are not chess games and carry no score line.
 */
export function normalizeGame(p: PublicPairingRow) {
  const white = p.white_name ?? null;
  const black = p.is_bye ? null : (p.black_name ?? null);
  const code = p.result_code as ResultCode | null;
  if (p.is_bye || code === "bye") {
    return {
      type: "bye" as const,
      player: white,
      pointsAwarded: code ? whiteScoreFor("bye") : null,
    };
  }
  if (!code)
    return {
      type: "game" as const,
      whitePlayer: white,
      blackPlayer: black,
      result: null,
      status: "not played yet",
    };
  if (code === "unplayed")
    return {
      type: "game" as const,
      whitePlayer: white,
      blackPlayer: black,
      result: "unplayed",
      winner: null,
    };
  const w = whiteScoreFor(code);
  const result = w === 1 ? "1-0" : w === 0 ? "0-1" : "½-½";
  const winner = w === 1 ? white : w === 0 ? black : null;
  const loser = w === 1 ? black : w === 0 ? white : null;
  return {
    type: "game" as const,
    whitePlayer: white,
    blackPlayer: black,
    result,
    outcome: w === 0.5 ? "draw" : w === 1 ? "white won" : "black won",
    winner,
    loser,
    ...(code === "forfeit_w" || code === "forfeit_b" ? { forfeit: true } : {}),
  };
}

const matches = (name: string | null | undefined, query?: string) =>
  !query || (name ?? "").toLowerCase().includes(query.toLowerCase());

const ROUND_STATUS: Record<string, string> = {
  paired: "paired (published, not started)",
  in_progress: "in progress",
  completed: "completed",
  pending: "not published",
};

function visibleFields(s: PublicTournamentSnapshot) {
  const f = new Set(s.tournament.player_fields);
  return {
    rating: f.has("rating"),
    federation: f.has("federation"),
    club: f.has("club"),
    regNo: f.has("registration_number"),
  };
}

function currentRoundNumber(s: PublicTournamentSnapshot): number | null {
  const live = s.rounds.filter((r) => r.status !== "completed");
  const pick = live[0] ?? s.rounds[s.rounds.length - 1];
  return pick?.round_number ?? null;
}

function pairingRow(p: PublicPairingRow, regNo = false) {
  return {
    board: p.board_number,
    ...normalizeGame(p),
    // Public registration numbers disambiguate players who share a name.
    ...(regNo && p.white_registration_number
      ? { [p.is_bye ? "playerNo" : "whiteNo"]: p.white_registration_number }
      : {}),
    ...(regNo && !p.is_bye && p.black_registration_number
      ? { blackNo: p.black_registration_number }
      : {}),
  };
}

// ---- DTO builders (pure; exported for tests) --------------------------------

export function tournamentDTO(s: PublicTournamentSnapshot) {
  const t = s.tournament;
  return {
    name: t.name,
    status: t.status,
    totalRounds: t.num_rounds,
    currentRound: t.current_round,
    pairingSystem: t.pairing_system,
    event: t.event?.name ?? null,
    description: t.description ? t.description.slice(0, 800) : null,
    playerCount: s.players.length,
  };
}

export function standingsDTO(
  s: PublicTournamentSnapshot,
  args: { playerName?: string; limit?: number },
) {
  const f = visibleFields(s);
  const rows = s.standings.rows
    .filter((r) => matches(r.name, args.playerName))
    .slice(0, args.limit ?? 200)
    .map((r) => ({
      rank: r.rank,
      name: r.name,
      points: r.score,
      played: r.gamesPlayed,
      wins: r.wins,
      draws: r.draws,
      losses: r.losses,
      ...(f.rating ? { rating: r.rating } : {}),
      tiebreaks: Object.fromEntries(s.standings.tiebreakOrder.map((k) => [k, r.tiebreaks[k]])),
    }));
  return { roundsCounted: s.standings.roundsCounted, totalPlayers: s.standings.rows.length, rows };
}

export function pairingsDTO(
  s: PublicTournamentSnapshot,
  args: { roundNumber?: number; playerName?: string },
) {
  const n = args.roundNumber ?? currentRoundNumber(s);
  const r = s.rounds.find((x) => x.round_number === n);
  if (!r) {
    return {
      round: n,
      available: false,
      note: "No published pairings for this round.",
      publishedRounds: s.rounds.map((x) => x.round_number),
    };
  }
  return {
    round: r.round_number,
    status: ROUND_STATUS[r.status] ?? r.status,
    pairings: r.pairings
      .filter(
        (p) => matches(p.white_name, args.playerName) || matches(p.black_name, args.playerName),
      )
      .map((p) => pairingRow(p, visibleFields(s).regNo)),
  };
}

export function playersDTO(s: PublicTournamentSnapshot, args: { search?: string }) {
  const f = visibleFields(s);
  const list = s.players.filter((p) => matches(p.name, args.search));
  return {
    totalPlayers: s.players.length,
    matching: list.length,
    players: list.slice(0, 300).map((p) => ({
      name: p.name,
      ...(f.rating ? { rating: p.rating } : {}),
      ...(f.federation && p.federation ? { federation: p.federation } : {}),
      ...(f.club && p.club_name ? { club: p.club_name } : {}),
      ...(f.regNo && p.registration_number ? { registrationNumber: p.registration_number } : {}),
      ...(p.is_active ? {} : { withdrawn: true }),
    })),
  };
}

export function roundsDTO(s: PublicTournamentSnapshot) {
  const completed = s.rounds.filter((r) => r.status === "completed").map((r) => r.round_number);
  const active = s.rounds.filter((r) => r.status !== "completed").map((r) => r.round_number);
  const last = s.rounds[s.rounds.length - 1]?.round_number ?? 0;
  return {
    totalRounds: s.tournament.num_rounds,
    tournamentStatus: s.tournament.status,
    currentRound: currentRoundNumber(s),
    activeRounds: active,
    completedRounds: completed,
    nextRound: last < s.tournament.num_rounds && active.length === 0 ? last + 1 : null,
    rounds: s.rounds.map((r) => ({
      round: r.round_number,
      status: ROUND_STATUS[r.status] ?? r.status,
    })),
  };
}

export function resultsDTO(
  s: PublicTournamentSnapshot,
  args: { roundNumber?: number; playerName?: string },
) {
  const scored = s.rounds.filter(
    (r) => r.is_scored && (!args.roundNumber || r.round_number === args.roundNumber),
  );
  if (args.roundNumber && scored.length === 0) {
    return {
      round: args.roundNumber,
      available: false,
      note: "No public results for this round yet.",
    };
  }
  const regNo = visibleFields(s).regNo;
  return {
    rounds: scored.map((r) => {
      const rows = r.pairings
        .filter(
          (p) => matches(p.white_name, args.playerName) || matches(p.black_name, args.playerName),
        )
        .map((p) => pairingRow(p, regNo));
      // Byes are listed separately per round so they are never read as games.
      return {
        round: r.round_number,
        status: ROUND_STATUS[r.status] ?? r.status,
        games: rows.filter((g) => g.type === "game"),
        byes: rows.filter((g) => g.type === "bye"),
      };
    }),
  };
}

// ---- Executor ---------------------------------------------------------------

export type ToolContext = { tournamentId: string; load: SnapshotLoader };

/** Per-request executor; loads the snapshot at most once, only when a tool runs. */
export function createToolExecutor(ctx: ToolContext) {
  let pending: Promise<PublicTournamentResult> | null = null;
  const snapshot = () => (pending ??= ctx.load(ctx.tournamentId));

  return async function execute(name: string, rawArgs: unknown): Promise<unknown> {
    if (!(AI_TOOL_NAMES as readonly string[]).includes(name)) {
      return { error: "Unknown tool. Only the approved public tournament tools are available." };
    }
    const tool = name as AIToolName;
    const parsed = ARG_SCHEMAS[tool].safeParse(rawArgs ?? {});
    if (!parsed.success) return { error: "Invalid tool arguments." };
    const args = parsed.data as Record<string, never>;

    let result: PublicTournamentResult;
    try {
      result = await snapshot();
    } catch {
      return { error: TOOL_UNAVAILABLE };
    }
    if (result.state !== "online") return { error: TOOL_NOT_PUBLIC };
    const s = result.snapshot;
    if (s.tournament.id !== ctx.tournamentId) return { error: TOOL_UNAVAILABLE };

    switch (tool) {
      case "get_public_tournament":
        return tournamentDTO(s);
      case "get_public_standings":
        return standingsDTO(s, args);
      case "get_public_pairings":
        return pairingsDTO(s, args);
      case "get_public_players":
        return playersDTO(s, args);
      case "get_public_rounds":
        return roundsDTO(s);
      case "get_public_results":
        return resultsDTO(s, args);
    }
  };
}
