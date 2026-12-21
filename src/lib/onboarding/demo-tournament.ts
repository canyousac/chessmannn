// Read-only demo tournament for the Getting Started tour.
//
// One deterministic dataset is projected into the exact shapes the real
// tournament reads return (Tournament, EnrolledPlayer, RoundDetail,
// AttendanceRow, PublicTournamentSnapshot), so the production organizer and
// public pages render it unchanged. Nothing here touches the database; the
// demo never appears in listings, reports, exports, payments or search.

import { buildCrossTable } from "@/services/crosstable/crossTable.functions";
import { buildPublicFacts, factsToStandingsInput } from "@/services/public/public.mappers";
import type { PublicTournamentSnapshot, RawRoundRow } from "@/services/public/public.types";
import {
  deriveRoundPhase,
  type ResultCode,
  type RoundStatus,
} from "@/services/round/rounds.schema";
import type { RoundDetail } from "@/services/round/rounds.mappers";
import { computeStandings } from "@/services/standings/standings.functions";
import type { AttendanceRow } from "@/lib/checkin/attendance";
import type { EnrolledPlayer } from "@/services/tournament/enrollment.functions";
import type { Tournament } from "@/services/tournament/tournaments.functions";

/** Reserved slug; real tournaments may not use it (see slugSchema). */
export const DEMO_TOURNAMENT_SLUG = "chessmanager-demo";
export const DEMO_TOURNAMENT_ID = "00000000-0000-4000-8000-00000000d3e0";
export const DEMO_TOURNAMENT_NAME = "ChessManager Demo Tournament";
export const DEMO_READ_ONLY_MESSAGE = "This is a read-only demo tournament. Changes are not saved.";

export function isDemoTournamentSlug(slug: string | null | undefined): boolean {
  return slug === DEMO_TOURNAMENT_SLUG;
}

const T0 = "2026-01-10T09:00:00.000Z";
const pid = (n: number) => `00000000-0000-4000-8000-0000000d0${String(n).padStart(3, "0")}`;
const rid = (n: number) => `00000000-0000-4000-8000-0000000d1${String(n).padStart(3, "0")}`;

const PLAYERS = [
  { name: "Ananya Rao", rating: 1842, fed: "IND", checkedIn: true },
  { name: "Vikram Shah", rating: 1795, fed: "IND", checkedIn: true },
  { name: "Meera Iyer", rating: 1710, fed: "IND", checkedIn: true },
  { name: "Rohan Gupta", rating: 1688, fed: "IND", checkedIn: true },
  { name: "Kabir Mehta", rating: 1620, fed: "IND", checkedIn: true },
  { name: "Sara Thomas", rating: 1575, fed: "IND", checkedIn: true },
  { name: "Arjun Nair", rating: 1540, fed: "IND", checkedIn: true },
  { name: "Diya Kapoor", rating: 1495, fed: "IND", checkedIn: false },
].map((p, i) => ({
  ...p,
  id: pid(i + 1),
  seed: i + 1,
  regNo: `DEMO-${String(i + 1).padStart(4, "0")}`,
}));

const NAME_BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

/** [white seed, black seed, result | null]. Seeds are 1-based. */
type Board = [number, number, ResultCode | null];
const ROUNDS: { status: RoundStatus; boards: Board[] }[] = [
  {
    status: "completed",
    boards: [
      [1, 5, "1-0"],
      [6, 2, "0-1"],
      [3, 7, "1-0"],
      [8, 4, "0.5-0.5"],
    ],
  },
  {
    status: "completed",
    boards: [
      [2, 1, "0.5-0.5"],
      [4, 3, "0-1"],
      [5, 6, "1-0"],
      [7, 8, "1-0"],
    ],
  },
  {
    status: "in_progress",
    boards: [
      [3, 2, "0.5-0.5"],
      [1, 4, null],
      [6, 7, null],
      [8, 5, null],
    ],
  },
];

const SCORE: Record<string, number> = { "1-0": 1, "0-1": 0, "0.5-0.5": 0.5 };

export function demoTournament(): Tournament {
  return {
    id: DEMO_TOURNAMENT_ID,
    organization_id: "00000000-0000-4000-8000-0000000d0f00",
    owner_id: "00000000-0000-4000-8000-0000000d0f01",
    name: DEMO_TOURNAMENT_NAME,
    slug: DEMO_TOURNAMENT_SLUG,
    registration_code: "DEMO",
    num_rounds: 5,
    pairing_system: "dutch_swiss" as Tournament["pairing_system"],
    mode: "offline" as Tournament["mode"],
    tiebreak_order: [],
    status: "running",
    is_public: true,
    current_round: ROUNDS.length,
    player_fields: null,
    event_id: null,
    venue: "ChessManager Club Hall",
    venue_address: "Demo venue",
    venue_maps_url: null,
    start_date: "2026-01-10",
    end_date: "2026-01-11",
    created_at: T0,
    updated_at: T0,
    player_count: PLAYERS.length,
  };
}

export function demoEnrollments(): EnrolledPlayer[] {
  return PLAYERS.map((p, i) => ({
    id: `00000000-0000-4000-8000-0000000d2${String(i + 1).padStart(3, "0")}`,
    tournament_id: DEMO_TOURNAMENT_ID,
    player_id: p.id,
    seed: p.seed,
    is_active: true,
    withdrawn_round: null,
    has_received_bye: false,
    num_black_games: 0,
    registration_number: p.regNo,
    player: {
      id: p.id,
      name: p.name,
      rating: p.rating,
      federation: p.fed,
      club_id: null,
      club_name: null,
      player_type: "individual" as EnrolledPlayer["player"]["player_type"],
      external_id: null,
      avatar_slug: null,
      gender: null,
      dob: null,
      phone: null,
      email: null,
      archived_at: null,
    },
  }));
}

export function demoCheckins(): AttendanceRow[] {
  return PLAYERS.map((p, i) => ({
    registration_id: `00000000-0000-4000-8000-0000000d3${String(i + 1).padStart(3, "0")}`,
    player_id: p.id,
    full_name: p.name,
    registration_number: p.regNo,
    email: null,
    parent_name: null,
    phone: null,
    fide_id: null,
    rating: p.rating,
    section: null,
    category: null,
    status: (p.checkedIn ? "checked_in" : "approved") as AttendanceRow["status"],
    payment_status: "paid",
    checked_in: p.checkedIn,
    checked_in_at: p.checkedIn ? T0 : null,
    checked_in_by: null,
    method: p.checkedIn ? ("manual" as AttendanceRow["method"]) : null,
  }));
}

export function demoRounds(): RoundDetail[] {
  return ROUNDS.map((r, ri) => {
    const pairings = r.boards.map(([w, b, code], bi) => {
      const white = PLAYERS[w - 1]!;
      const black = PLAYERS[b - 1]!;
      return {
        id: `00000000-0000-4000-8000-0000000d4${ri}${String(bi).padStart(2, "0")}`,
        board_number: bi + 1,
        white_player_id: white.id,
        black_player_id: black.id,
        is_manual: false,
        is_bye: false,
        white: { id: white.id, name: white.name, rating: white.rating },
        black: { id: black.id, name: black.name, rating: black.rating },
        result: code
          ? {
              id: `00000000-0000-4000-8000-0000000d5${ri}${String(bi).padStart(2, "0")}`,
              result_code: code,
              white_score: SCORE[code] ?? 0,
            }
          : null,
      };
    });
    const published_at = T0;
    return {
      id: rid(ri + 1),
      tournament_id: DEMO_TOURNAMENT_ID,
      round_number: ri + 1,
      status: r.status,
      published_at,
      completed_at: r.status === "completed" ? T0 : null,
      bye_player_id: null,
      created_at: T0,
      pairings,
      phase: deriveRoundPhase({
        status: r.status,
        published_at,
        pairing_count: pairings.length,
        has_manual_edits: false,
      }),
    };
  });
}

export function demoRoundEligibility() {
  const eligible = PLAYERS.filter((p) => p.checkedIn).map((p) => p.id);
  return {
    uses_check_in: true,
    eligible: eligible.length,
    eligible_player_ids: eligible,
    confirmed: PLAYERS.length,
    not_checked_in: PLAYERS.length - eligible.length,
  };
}

/** The Results snapshot, derived with the same engines as real tournaments. */
export function demoSnapshot(): PublicTournamentSnapshot {
  const t = demoTournament();
  const rounds: RawRoundRow[] = demoRounds().map((r) => ({
    round_number: r.round_number,
    status: r.status,
    published_at: r.published_at,
    completed_at: r.completed_at,
    pairings: r.pairings.map((p) => ({
      board_number: p.board_number,
      white_player_id: p.white_player_id,
      black_player_id: p.black_player_id,
      is_bye: p.is_bye,
      results: p.result
        ? { result_code: p.result.result_code, white_score: p.result.white_score }
        : null,
    })),
  }));
  const facts = buildPublicFacts({
    tournament: {
      id: t.id,
      name: t.name,
      slug: t.slug,
      num_rounds: t.num_rounds,
      pairing_system: t.pairing_system,
      status: t.status,
      current_round: t.current_round,
      tiebreak_order: t.tiebreak_order,
      created_at: t.created_at,
      updated_at: t.updated_at,
      is_public: true,
      event_id: null,
      description: null,
      event: null,
    },
    enrollments: PLAYERS.map((p) => ({ player_id: p.id, seed: p.seed, is_active: true })),
    players: PLAYERS.map((p) => ({
      id: p.id,
      name: p.name,
      rating: p.rating,
      federation: p.fed,
      club_name: null,
    })),
    rounds,
    fetched_at: T0,
    checkedInPlayerIds: PLAYERS.filter((p) => p.checkedIn).map((p) => p.id),
    usesCheckIn: true,
    registrationNumbers: PLAYERS.map((p) => ({ player_id: p.id, registration_number: p.regNo })),
    playerFields: null,
  });
  const input = factsToStandingsInput(facts);
  const standings = computeStandings(input);
  return {
    ...facts,
    standings: {
      rows: standings.rows,
      tiebreakOrder: standings.tiebreakOrder,
      roundsCounted: standings.roundsCounted,
    },
    crossTable: buildCrossTable({ ...input, tiebreakOrder: [] }),
  };
}

/**
 * Demo answers for the organizer page's read query keys. `undefined` means
 * "not a demo-scoped read" (e.g. the signed-in user's workspace access).
 */
export function resolveDemoQuery(key: readonly unknown[]): unknown {
  const [head, a, b] = key;
  if (head === "tournament" && a === DEMO_TOURNAMENT_SLUG) return demoTournament();
  if (head === "standings" && a === "results" && b === DEMO_TOURNAMENT_ID) return demoSnapshot();
  // No saved form yet: the panel shows its starter template (read-only).
  if (head === "feedback-form" && JSON.stringify(a ?? null).includes(DEMO_TOURNAMENT_ID))
    return { form: null, fields: [], displayOptions: null };
  if (a !== DEMO_TOURNAMENT_ID) return head === "clubs" ? [] : undefined;
  switch (head) {
    case "tournament-enrollments":
      return demoEnrollments();
    case "tournament-checkins":
      return demoCheckins();
    case "rounds":
      return demoRounds();
    case "round-eligibility":
      return demoRoundEligibility();
    case "tournament-player-fields":
      return null;
    default:
      return null;
  }
}

export function demoPlayerName(id: string): string | undefined {
  return NAME_BY_ID.get(id)?.name;
}

/**
 * Public /demo (no account): every read resolves locally, so a visitor's demo
 * QueryClient never reaches the server. Workspace-level reads get the one
 * sample tournament; anything else is empty.
 */
export function resolvePublicDemoQuery(key: readonly unknown[]): unknown {
  const scoped = resolveDemoQuery(key);
  if (scoped !== undefined) return scoped;
  const [head, a] = key;
  if (head === "tournaments") return a === "playing-in" ? [] : [demoTournament()];
  if (head === "orbiter-workspace") {
    return {
      academyId: null,
      academyName: "ChessManager Demo",
      role: "owner",
      status: "active",
      tournaments: [],
      eventIds: [],
    };
  }
  if (head === "events") return [];
  return null;
}
