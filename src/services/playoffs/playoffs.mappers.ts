import type {
  MatchSlot,
  Playoff,
  PlayoffBundle,
  PlayoffMatch,
  PlayoffMatchResult,
  PlayoffPurpose,
  PlayoffRound,
  PlayoffStatus,
  PlayoffType,
} from "./playoffs.types";
import { deriveRoundStatus } from "./progress-playoff";

/**
 * Row → domain mappers shared by the authenticated and public playoff reads
 * (ADR-0018). Pure functions, no Supabase client.
 */

export interface RawPlayoffRow {
  id: string;
  tournament_id: string;
  name: string;
  type: PlayoffType;
  purpose: PlayoffPurpose;
  status: PlayoffStatus;
  bracket_size: number;
  num_rounds: number;
  champion_player_id: string | null;
  notes: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface RawPlayoffPlayerRow {
  id: string;
  player_id: string;
  seed: number;
  tournament_score: number | string | null;
}

export interface RawPlayoffMatchRow {
  id: string;
  playoff_round_id: string;
  board_number: number;
  white_player_id: string | null;
  black_player_id: string | null;
  result: PlayoffMatchResult | null;
  winner_player_id: string | null;
  next_match_id: string | null;
  next_slot: MatchSlot | null;
  is_bye: boolean;
  replay_count: number;
}

export interface RawPlayoffRoundRow {
  id: string;
  round_number: number;
  label: string;
}

export interface PlayerInfo {
  name: string;
  rating: number;
}

export function toPlayoff(row: RawPlayoffRow): Playoff {
  return {
    id: row.id,
    tournament_id: row.tournament_id,
    name: row.name,
    type: row.type,
    purpose: row.purpose,
    status: row.status,
    bracket_size: row.bracket_size,
    num_rounds: row.num_rounds,
    champion_player_id: row.champion_player_id,
    notes: row.notes,
    created_at: row.created_at,
    completed_at: row.completed_at,
  };
}

export function buildPlayoffBundle(input: {
  playoff: RawPlayoffRow;
  players: RawPlayoffPlayerRow[];
  rounds: RawPlayoffRoundRow[];
  matches: RawPlayoffMatchRow[];
  playerInfo: ReadonlyMap<string, PlayerInfo>;
}): PlayoffBundle {
  const playoff = toPlayoff(input.playoff);

  const players = [...input.players]
    .sort((a, b) => a.seed - b.seed)
    .map((p) => {
      const info = input.playerInfo.get(p.player_id);
      return {
        id: p.id,
        player_id: p.player_id,
        seed: p.seed,
        name: info?.name ?? "Unknown",
        rating: info?.rating ?? 0,
        tournament_score: p.tournament_score == null ? null : Number(p.tournament_score),
      };
    });

  const roundNumberById = new Map(input.rounds.map((r) => [r.id, r.round_number]));

  const rounds: PlayoffRound[] = [...input.rounds]
    .sort((a, b) => a.round_number - b.round_number)
    .map((r) => {
      const matches: PlayoffMatch[] = input.matches
        .filter((m) => m.playoff_round_id === r.id)
        .sort((a, b) => a.board_number - b.board_number)
        .map((m) => ({
          id: m.id,
          playoff_round_id: m.playoff_round_id,
          round_number: roundNumberById.get(m.playoff_round_id) ?? r.round_number,
          board_number: m.board_number,
          white_player_id: m.white_player_id,
          black_player_id: m.black_player_id,
          result: m.result,
          winner_player_id: m.winner_player_id,
          next_match_id: m.next_match_id,
          next_slot: m.next_slot,
          is_bye: m.is_bye,
          replay_count: m.replay_count,
        }));
      return {
        id: r.id,
        round_number: r.round_number,
        label: r.label,
        status: deriveRoundStatus(matches),
        matches,
      };
    });

  const championName = playoff.champion_player_id
    ? (input.playerInfo.get(playoff.champion_player_id)?.name ?? null)
    : null;

  return { playoff, players, rounds, champion_name: championName };
}

/** Flattens the bundle back to a match list for the progression helpers. */
export function allMatches(bundle: PlayoffBundle): PlayoffMatch[] {
  return bundle.rounds.flatMap((r) => r.matches);
}

export function playerNameMap(bundle: PlayoffBundle): Map<string, string> {
  return new Map(bundle.players.map((p) => [p.player_id, p.name]));
}
