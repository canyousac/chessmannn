import { buildCrossTable } from "@/services/crosstable/crossTable.functions";
import { computeStandings } from "@/services/standings/standings.functions";
import { buildPublicFacts, factsToStandingsInput } from "@/services/public/public.mappers";
import type {
  PublicTournamentSnapshot,
  RawPublicTournamentData,
} from "@/services/public/public.types";

export function rawFixture(overrides: Partial<RawPublicTournamentData> = {}) {
  const raw: RawPublicTournamentData = {
    tournament: {
      id: "t1",
      name: "Spring Open",
      slug: "spring-open",
      num_rounds: 3,
      pairing_system: "dutch_swiss",
      status: "running",
      current_round: 2,
      tiebreak_order: ["buchholz_cut1", "buchholz"],
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
    },
    players: [
      { id: "p1", name: "Alice", rating: 2100, federation: "USA" },
      { id: "p2", name: "Bob, Jr", rating: 2000, federation: "GER" },
      { id: "p3", name: "=Carol", rating: 1900, federation: null },
      { id: "p4", name: "Dave", rating: 1800, federation: null },
    ],
    enrollments: [
      { player_id: "p1", seed: 1, is_active: true },
      { player_id: "p2", seed: 2, is_active: true },
      { player_id: "p3", seed: 3, is_active: true },
      { player_id: "p4", seed: 4, is_active: true },
    ],
    registrationNumbers: [
      { player_id: "p1", registration_number: "SO-0001" },
      { player_id: "p2", registration_number: "SO-0002" },
      { player_id: "p3", registration_number: "SO-0003" },
    ],
    rounds: [
      {
        round_number: 1,
        status: "completed",
        published_at: "2026-01-01T10:00:00.000Z",
        completed_at: "2026-01-01T12:00:00.000Z",
        pairings: [
          {
            board_number: 1,
            white_player_id: "p1",
            black_player_id: "p4",
            is_bye: false,
            results: [{ result_code: "white_win", white_score: 1 }],
          },
          {
            board_number: 2,
            white_player_id: "p2",
            black_player_id: "p3",
            is_bye: false,
            results: [{ result_code: "draw", white_score: 0.5 }],
          },
        ],
      },
      {
        round_number: 2,
        status: "paired",
        published_at: "2026-01-02T10:00:00.000Z",
        completed_at: null,
        pairings: [
          {
            board_number: 1,
            white_player_id: "p1",
            black_player_id: "p2",
            is_bye: false,
            results: [],
          },
          {
            board_number: 2,
            white_player_id: "p3",
            black_player_id: null,
            is_bye: true,
            results: [{ result_code: "bye", white_score: 1 }],
          },
        ],
      },
      // Unpublished working round: must never appear publicly.
      {
        round_number: 3,
        status: "paired",
        published_at: null,
        completed_at: null,
        pairings: [
          {
            board_number: 1,
            white_player_id: "p4",
            black_player_id: "p1",
            is_bye: false,
            results: [],
          },
        ],
      },
    ],
    fetched_at: "2026-01-02T11:00:00.000Z",
  } as RawPublicTournamentData;

  return { ...raw, ...overrides } as RawPublicTournamentData;
}

/** Mirrors exactly what the public server function returns. */
export function snapshotFixture(
  raw: RawPublicTournamentData = rawFixture(),
): PublicTournamentSnapshot {
  const facts = buildPublicFacts(raw);
  const standings = computeStandings(factsToStandingsInput(facts));
  return {
    ...facts,
    standings: {
      rows: standings.rows,
      tiebreakOrder: standings.tiebreakOrder,
      roundsCounted: standings.roundsCounted,
    },
    crossTable: buildCrossTable({ ...factsToStandingsInput(facts), tiebreakOrder: [] }),
  };
}

/** Deterministic large tournament for performance assertions. */
export function largeRawFixture(playerCount = 600, roundCount = 9): RawPublicTournamentData {
  const players = Array.from({ length: playerCount }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    rating: 2400 - i,
    federation: null,
  }));
  const enrollments = players.map((p, i) => ({
    player_id: p.id,
    seed: i + 1,
    is_active: true,
  }));
  const rounds = Array.from({ length: roundCount }, (_, r) => ({
    round_number: r + 1,
    status: "completed",
    published_at: "2026-01-01T10:00:00.000Z",
    completed_at: "2026-01-01T12:00:00.000Z",
    pairings: Array.from({ length: Math.floor(playerCount / 2) }, (_, b) => {
      const white = players[(b * 2 + r) % playerCount];
      const black = players[(b * 2 + 1 + r) % playerCount];
      return {
        board_number: b + 1,
        white_player_id: white.id,
        black_player_id: black.id,
        is_bye: false,
        results: [
          b % 3 === 0
            ? { result_code: "draw", white_score: 0.5 }
            : { result_code: "white_win", white_score: 1 },
        ],
      };
    }),
  }));

  return {
    tournament: {
      id: "big",
      name: "Mega Open",
      slug: "mega-open",
      num_rounds: roundCount,
      pairing_system: "dutch_swiss",
      status: "running",
      current_round: roundCount,
      tiebreak_order: ["buchholz_cut1", "buchholz", "sonneborn_berger"],
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    players,
    enrollments,
    rounds,
    fetched_at: "2026-01-01T13:00:00.000Z",
  } as unknown as RawPublicTournamentData;
}
