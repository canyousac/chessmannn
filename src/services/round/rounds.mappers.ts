import {
  deriveRoundPhase,
  type RoundPhase,
  type RoundStatus,
  type ResultCode,
  whiteScoreFor,
} from "./rounds.schema";

export interface PlayerRef {
  id: string;
  name: string;
  rating: number;
}

export interface PairingRow {
  id: string;
  board_number: number;
  white_player_id: string | null;
  black_player_id: string | null;
  is_manual: boolean;
  is_bye: boolean;
  white: PlayerRef | null;
  black: PlayerRef | null;
  result: { id: string; result_code: ResultCode; white_score: number } | null;
}

export interface RoundDetail {
  id: string;
  tournament_id: string;
  round_number: number;
  status: RoundStatus;
  published_at: string | null;
  completed_at: string | null;
  bye_player_id: string | null;
  created_at: string;
  phase: RoundPhase;
  pairings: PairingRow[];
}

export const ROUND_SELECT =
  "id, tournament_id, round_number, status, bye_player_id, published_at, completed_at, created_at, " +
  "pairings(id, board_number, white_player_id, black_player_id, is_manual, is_bye, " +
  "white:players!pairings_white_player_id_fkey(id, name, rating), " +
  "black:players!pairings_black_player_id_fkey(id, name, rating), " +
  "results(id, result_code, white_score))";

type Raw = Record<string, unknown>;

function first<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return (value as T) ?? null;
}

export function mapRound(raw: Raw): RoundDetail {
  const rawPairings = (raw.pairings as Raw[] | null) ?? [];
  const pairings: PairingRow[] = rawPairings
    .map((p) => {
      const result = first<{ id: string; result_code: ResultCode; white_score: string | number }>(
        p.results,
      );
      return {
        id: p.id as string,
        board_number: p.board_number as number,
        white_player_id: (p.white_player_id as string | null) ?? null,
        black_player_id: (p.black_player_id as string | null) ?? null,
        is_manual: Boolean(p.is_manual),
        is_bye: Boolean(p.is_bye),
        white: first<PlayerRef>(p.white),
        black: first<PlayerRef>(p.black),
        result: result
          ? {
              id: result.id,
              result_code: result.result_code,
              white_score: Number(result.white_score),
            }
          : null,
      };
    })
    .sort((a, b) => a.board_number - b.board_number);

  const status = raw.status as RoundStatus;
  const published_at = (raw.published_at as string | null) ?? null;

  return {
    id: raw.id as string,
    tournament_id: raw.tournament_id as string,
    round_number: raw.round_number as number,
    status,
    published_at,
    completed_at: (raw.completed_at as string | null) ?? null,
    bye_player_id: (raw.bye_player_id as string | null) ?? null,
    created_at: raw.created_at as string,
    pairings,
    phase: deriveRoundPhase({
      status,
      published_at,
      pairing_count: pairings.length,
      has_manual_edits: pairings.some((p) => p.is_manual),
    }),
  };
}

/**
 * Optimistic result update (Bug Fix Sprint): returns a new rounds array with
 * the given pairing's result replaced locally, so the arbiter sees the
 * board update instantly while the server write is still in flight.
 * Pure — no mutation of the input.
 */
export function applyOptimisticResult(
  rounds: RoundDetail[],
  pairingId: string,
  code: ResultCode,
): RoundDetail[] {
  return rounds.map((round) => {
    if (!round.pairings.some((p) => p.id === pairingId)) return round;
    return {
      ...round,
      pairings: round.pairings.map((p) =>
        p.id === pairingId
          ? {
              ...p,
              result: {
                id: p.result?.id ?? `optimistic:${pairingId}`,
                result_code: code,
                white_score: whiteScoreFor(code),
              },
            }
          : p,
      ),
    };
  });
}
