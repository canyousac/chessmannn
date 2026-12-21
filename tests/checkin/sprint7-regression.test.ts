// Phase 6.0 Sprint 7 — end-to-end participant-boundary regression.
//
// This suite adds no feature. It proves the invariant the previous sprints
// implemented, across the whole chain:
//
//   registration → payment eligibility → check-in → participant boundary
//   → pairing/rounds → standings/cross-table → public participant views
//
// Everything is exercised through the EXISTING modules; no eligibility rule is
// re-implemented here. Server authority is proved with fake Supabase clients so
// the real query shapes (and the fact that the client never supplies player
// ids) are covered without a live database.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  isPaymentSettled,
  isSelectable,
  SETTLED_PAYMENT_STATUSES,
  type AttendanceRow,
} from "@/lib/checkin/attendance";
import {
  collectHistoricalPlayerIds,
  filterActiveParticipants,
  resolveActiveParticipantIds,
} from "@/lib/checkin/participants";
import {
  isPairingEligible,
  resolvePairingPool,
  NO_CHECKED_IN_PLAYERS_MESSAGE,
  type PoolRegistration,
} from "@/lib/checkin/pairing-pool";
import { eligibilityFailure, SCAN_ERROR_MESSAGES } from "@/lib/checkin/scan";
import { loadPairingPool } from "@/services/round/pairing-pool.server";
import { performBulkCheckIn, performCheckIn } from "@/services/checkin/checkin.scan.server";
import { buildPublicFacts } from "@/services/public/public.mappers";
import { buildCrossTable } from "@/services/crosstable/crossTable.functions";
import { computeStandings } from "@/services/standings/standings.functions";
import type { RawPublicTournamentData } from "@/services/public/public.types";
import type { RegistrationStatus } from "@/services/registration/registration.types";
import type { StandingsInput, StandingsInputRound } from "@/services/standings/standings.types";

const TOURNAMENT = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function reg(overrides: Partial<PoolRegistration> & { registration_id: string }): PoolRegistration {
  return {
    player_id: `player-${overrides.registration_id}`,
    status: "approved" as RegistrationStatus,
    payment_status: "approved",
    checked_in: false,
    ...overrides,
  };
}

interface DbRow {
  id: string;
  player_id: string | null;
  status: RegistrationStatus;
  registration_payments: { status: string }[];
  registration_checkins: { checked_in: boolean }[];
}

function dbRow(
  id: string,
  overrides: Partial<Omit<DbRow, "id">> & { payment?: string | null; checkedIn?: boolean } = {},
): DbRow {
  const payment = overrides.payment === undefined ? "approved" : overrides.payment;
  return {
    id,
    player_id: overrides.player_id === undefined ? `player-${id}` : overrides.player_id,
    status: overrides.status ?? ("approved" as RegistrationStatus),
    registration_payments: payment === null ? [] : [{ status: payment }],
    registration_checkins: [{ checked_in: overrides.checkedIn ?? false }],
  };
}

/** Minimal stand-in for the RLS-scoped client `loadPairingPool` receives. */
function poolClient(rows: DbRow[], calls: { table?: string; filter?: [string, string] } = {}) {
  return {
    from(table: string) {
      calls.table = table;
      return {
        select() {
          return {
            eq(column: string, value: string) {
              calls.filter = [column, value];
              return Promise.resolve({ data: rows, error: null });
            },
          };
        },
      };
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double for the generated client
  } as any;
}

interface WriteLog {
  upserts: { rows: Record<string, unknown>[]; onConflict: string | undefined }[];
}

/** Stand-in for the check-in write path (registrations read + attendance upsert). */
function checkInClient(row: Record<string, unknown> | null, log: WriteLog) {
  return {
    from(table: string) {
      if (table === "registrations") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }),
            in: () => Promise.resolve({ data: row ? [row] : [], error: null }),
          }),
        };
      }
      return {
        upsert: (
          rows: Record<string, unknown> | Record<string, unknown>[],
          opts?: { onConflict?: string },
        ) => {
          log.upserts.push({
            rows: Array.isArray(rows) ? rows : [rows],
            onConflict: opts?.onConflict,
          });
          return Promise.resolve({ error: null });
        },
      };
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double for the generated client
  } as any;
}

function registrationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "reg-1",
    organization_id: ORG,
    tournament_id: TOURNAMENT,
    full_name: "Ada Lovelace",
    registration_number: "CM-0001",
    rating: 1820,
    status: "approved",
    answers: {},
    registration_payments: [{ status: "approved" }],
    registration_checkins: [
      { checked_in: false, checked_in_at: null, checked_in_by: null, method: null },
    ],
    tournaments: { name: "City Open" },
    ...overrides,
  };
}

function played(white: string, black: string, code: string) {
  return { white_player_id: white, black_player_id: black, is_bye: false, result_code: code };
}

function byePairing(player: string) {
  return { white_player_id: player, black_player_id: null, is_bye: true, result_code: "bye" };
}

function round(number: number, pairings: StandingsInputRound["pairings"]): StandingsInputRound {
  return { round_number: number, is_scored: true, pairings };
}

// ---------------------------------------------------------------------------
// 1. Scenario matrix
// ---------------------------------------------------------------------------

describe("Sprint 7 · scenario matrix", () => {
  it("A — confirmed + approved + checked in is an active participant everywhere", () => {
    const row = reg({ registration_id: "a", checked_in: true });
    expect(isPairingEligible(row)).toBe(true);

    const pool = resolvePairingPool([row]);
    expect(pool.eligiblePlayerIds).toEqual(["player-a"]);

    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: ["player-a"],
      checkedInPlayerIds: pool.eligiblePlayerIds,
      historicalPlayerIds: [],
      usesCheckIn: true,
    });
    expect(active.has("player-a")).toBe(true);
  });

  it("B — confirmed + approved + NOT checked in is registered but not an active participant", () => {
    const row = reg({ registration_id: "b" });
    expect(isPairingEligible(row)).toBe(false);

    const pool = resolvePairingPool([row]);
    expect(pool.confirmedCount).toBe(1); // still registered/confirmed
    expect(pool.notCheckedInCount).toBe(1);
    expect(pool.eligiblePlayerIds).toEqual([]);

    // Enrolment in tournament_players must NOT make them active.
    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: ["player-b"],
      checkedInPlayerIds: [],
      historicalPlayerIds: [],
      usesCheckIn: true,
    });
    expect(active.has("player-b")).toBe(false);

    // The roster still offers them for check-in (registration view is intact).
    const rosterRow = {
      status: "approved",
      payment_status: "approved",
      checked_in: false,
    } as AttendanceRow;
    expect(isSelectable(rosterRow)).toBe(true);
  });

  it("C — unsettled payment states are rejected even when checked in", () => {
    for (const payment of ["submitted", "pending_verification", "rejected"]) {
      const row = reg({ registration_id: "c", payment_status: payment, checked_in: true });
      expect(isPairingEligible(row)).toBe(false);
      expect(resolvePairingPool([row]).eligiblePlayerIds).toEqual([]);
      expect(
        eligibilityFailure({ status: "approved" as RegistrationStatus, payment_status: payment }),
      ).toBe("payment_pending");
    }
  });

  it("D — free tournament: a missing payment row does not exclude a checked-in player", () => {
    const row = reg({ registration_id: "d", payment_status: null, checked_in: true });
    expect(isPaymentSettled(null)).toBe(true);
    expect(isPairingEligible(row)).toBe(true);
    expect(resolvePairingPool([row]).eligiblePlayerIds).toEqual(["player-d"]);
  });

  it("E — late check-in enters the next pool without touching stored rounds", () => {
    const rows = [1, 2, 3, 4].map((i) => reg({ registration_id: `${i}`, checked_in: true }));
    rows.push(reg({ registration_id: "5" }), reg({ registration_id: "6" }));

    const beforeRound1 = resolvePairingPool(rows);
    expect(beforeRound1.eligiblePlayerIds).toHaveLength(4);

    // Round 1 is stored history for those 4.
    const round1 = [
      { pairings: [played("player-1", "player-2", "1-0"), played("player-3", "player-4", "1-0")] },
    ];

    // Player 5 checks in afterwards.
    rows[4] = reg({ registration_id: "5", checked_in: true });
    const beforeRound2 = resolvePairingPool(rows);
    expect(beforeRound2.eligiblePlayerIds).toHaveLength(5);
    expect(beforeRound2.eligiblePlayerIds).toContain("player-5");

    // Round 1 history is untouched by the new resolve.
    expect(collectHistoricalPlayerIds(round1).sort()).toEqual([
      "player-1",
      "player-2",
      "player-3",
      "player-4",
    ]);
  });

  it("F — a late player is never back-filled into earlier rounds", () => {
    const round1 = [{ pairings: [played("a", "b", "1-0"), played("c", "d", "1-0")] }];
    expect(collectHistoricalPlayerIds(round1)).not.toContain("e");

    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: ["a", "b", "c", "d", "e"],
      checkedInPlayerIds: ["a", "b", "c", "d", "e"],
      historicalPlayerIds: collectHistoricalPlayerIds(round1),
      usesCheckIn: true,
    });
    expect(active.has("e")).toBe(true); // eligible going forward

    const standings = computeStandings({
      players: [
        { id: "a", name: "A", rating: 1500, is_active: true },
        { id: "b", name: "B", rating: 1500, is_active: true },
        { id: "c", name: "C", rating: 1500, is_active: true },
        { id: "d", name: "D", rating: 1500, is_active: true },
        { id: "e", name: "E", rating: 1500, is_active: true },
      ],
      rounds: [round(1, round1[0].pairings as StandingsInputRound["pairings"])],
      tiebreakOrder: ["buchholz"],
    } satisfies StandingsInput);
    const e = standings.rows.find((r) => r.player_id === "e")!;
    expect(e.score).toBe(0);
    expect(e.gamesPlayed).toBe(0);
  });

  it("G — a checked-in player who later becomes ineligible drops out of the pool", () => {
    for (const status of ["cancelled", "withdrawn", "rejected"] as RegistrationStatus[]) {
      const row = reg({ registration_id: "g", status, checked_in: true });
      expect(isPairingEligible(row)).toBe(false);
      expect(resolvePairingPool([row]).confirmedCount).toBe(0);
    }
    const unpaid = reg({ registration_id: "g", payment_status: "rejected", checked_in: true });
    expect(isPairingEligible(unpaid)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. Round generation — server authority
// ---------------------------------------------------------------------------

describe("Sprint 7 · round generation resolves the pool server-side", () => {
  it("6 registered / 4 checked in → exactly 4 players reach the pairing engine", async () => {
    const calls: { table?: string; filter?: [string, string] } = {};
    const rows = [
      dbRow("1", { checkedIn: true }),
      dbRow("2", { checkedIn: true }),
      dbRow("3", { checkedIn: true }),
      dbRow("4", { checkedIn: true }),
      dbRow("5"),
      dbRow("6"),
    ];
    const pool = await loadPairingPool(poolClient(rows, calls), TOURNAMENT);

    expect(calls.table).toBe("registrations");
    expect(calls.filter).toEqual(["tournament_id", TOURNAMENT]);
    expect(pool.usesCheckIn).toBe(true);
    expect(pool.eligiblePlayerIds.sort()).toEqual(["player-1", "player-2", "player-3", "player-4"]);
    expect(pool.notCheckedInCount).toBe(2);
  });

  it("after a late check-in the next resolve returns the current pool", async () => {
    const rows = [dbRow("1", { checkedIn: true }), dbRow("2", { checkedIn: true }), dbRow("3")];
    const first = await loadPairingPool(poolClient(rows), TOURNAMENT);
    expect(first.eligiblePlayerIds).toHaveLength(2);

    rows[2] = dbRow("3", { checkedIn: true });
    const second = await loadPairingPool(poolClient(rows), TOURNAMENT);
    expect(second.eligiblePlayerIds).toHaveLength(3);
    expect(second.eligiblePlayerIds).toContain("player-3");
  });

  it("stale client state cannot widen the pool — the DB row is authoritative", async () => {
    // UI still believes this player is checked in; the DB says undone.
    const rows = [dbRow("1", { checkedIn: false }), dbRow("2", { checkedIn: true })];
    const pool = await loadPairingPool(poolClient(rows), TOURNAMENT);
    expect(pool.eligiblePlayerIds).toEqual(["player-2"]);
  });

  it("no registrations at all → check-in does not gate the enrolment pool", async () => {
    const pool = await loadPairingPool(poolClient([]), TOURNAMENT);
    expect(pool.usesCheckIn).toBe(false);
    expect(pool.eligiblePlayerIds).toEqual([]);
  });

  it("blocks generation with a clear message when nobody is checked in", async () => {
    const pool = await loadPairingPool(poolClient([dbRow("1"), dbRow("2")]), TOURNAMENT);
    expect(pool.usesCheckIn && pool.eligiblePlayerIds.length === 0).toBe(true);
    expect(NO_CHECKED_IN_PLAYERS_MESSAGE).toMatch(
      /Mark players checked in before generating a round/,
    );
  });
});

// ---------------------------------------------------------------------------
// 3 & 4. Standings and cross-table history
// ---------------------------------------------------------------------------

describe("Sprint 7 · standings and cross-table preserve history for late check-ins", () => {
  const players = ["a", "b", "c", "d", "e"].map((id) => ({
    id,
    name: id.toUpperCase(),
    rating: 1500,
    is_active: true,
  }));

  const rounds: StandingsInputRound[] = [
    round(1, [played("a", "b", "1-0"), played("c", "d", "1-0")]),
    round(2, [played("a", "c", "1-0"), played("b", "d", "1-0"), byePairing("e")]),
  ];

  const active = resolveActiveParticipantIds({
    enrolledPlayerIds: players.map((p) => p.id),
    checkedInPlayerIds: ["a", "b", "c", "d", "e"],
    historicalPlayerIds: collectHistoricalPlayerIds(rounds),
    usesCheckIn: true,
  });

  const input: StandingsInput = {
    players: filterActiveParticipants(players, active),
    rounds,
    tiebreakOrder: ["buchholz", "wins"],
  };

  it("E scores only from the round they actually played", () => {
    const e = computeStandings(input).rows.find((r) => r.player_id === "e")!;
    expect(e.score).toBe(1); // the round 2 bye only
    expect(e.byes).toBe(1);
    expect(e.gamesPlayed).toBe(0);
  });

  it("existing players keep their historical scores", () => {
    const rows = computeStandings(input).rows;
    expect(rows.find((r) => r.player_id === "a")!.score).toBe(2);
    expect(rows.find((r) => r.player_id === "d")!.score).toBe(0);
  });

  it("cross table leaves E's round 1 cell empty and shows the real round 2 cell", () => {
    const ct = buildCrossTable({ ...input, tiebreakOrder: [] });
    const e = ct.rows.find((r) => r.player_id === "e")!;
    expect(ct.rounds).toEqual([1, 2]);
    expect(e.cells[0].opponent_id).toBeNull();
    expect(e.cells[0].is_bye).toBe(false);
    expect(e.cells[1].is_bye).toBe(true);
    expect(e.score).toBe(1);

    const a = ct.rows.find((r) => r.player_id === "a")!;
    expect(a.cells[0].opponent_id).toBe("b");
    expect(a.cells[0].symbol).toBe("1");
  });

  it("a not-checked-in player is dropped from the participant-facing views", () => {
    const partial = resolveActiveParticipantIds({
      enrolledPlayerIds: players.map((p) => p.id),
      checkedInPlayerIds: ["a", "b", "c", "d"],
      historicalPlayerIds: collectHistoricalPlayerIds([rounds[0]]),
      usesCheckIn: true,
    });
    expect(partial.has("e")).toBe(false);
    expect(filterActiveParticipants(players, partial).map((p) => p.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });
});

// ---------------------------------------------------------------------------
// 5. Public views use the same boundary
// ---------------------------------------------------------------------------

function publicData(overrides: Partial<RawPublicTournamentData> = {}): RawPublicTournamentData {
  return {
    tournament: {
      id: TOURNAMENT,
      name: "City Open",
      slug: "city-open",
      num_rounds: 3,
      pairing_system: "swiss_dutch",
      status: "in_progress",
      current_round: 1,
      tiebreak_order: ["buchholz"],
      created_at: "2026-08-01T00:00:00Z",
      updated_at: "2026-08-01T00:00:00Z",
      is_public: true,
    },
    enrollments: ["a", "b", "c", "d", "e"].map((id, i) => ({
      player_id: id,
      seed: i + 1,
      is_active: true,
    })),
    players: ["a", "b", "c", "d", "e"].map((id) => ({
      id,
      name: id.toUpperCase(),
      rating: 1500,
      federation: null,
    })),
    rounds: [
      {
        round_number: 1,
        status: "completed",
        published_at: "2026-08-01T10:00:00Z",
        completed_at: "2026-08-01T12:00:00Z",
        pairings: [
          {
            board_number: 1,
            white_player_id: "a",
            black_player_id: "b",
            is_bye: false,
            results: [{ result_code: "1-0", white_score: 1 }],
          },
          {
            board_number: 2,
            white_player_id: "c",
            black_player_id: "d",
            is_bye: false,
            results: [{ result_code: "1-0", white_score: 1 }],
          },
        ],
      },
    ],
    checkedInPlayerIds: ["a", "b", "c", "d"],
    usesCheckIn: true,
    ...overrides,
  };
}

describe("Sprint 7 · public views agree with the organizer boundary", () => {
  it("hides an enrolled but not checked-in player from the public participant set", () => {
    const facts = buildPublicFacts(publicData());
    expect(facts.players.map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("shows the player once they check in, without fabricating past results", () => {
    const facts = buildPublicFacts(publicData({ checkedInPlayerIds: ["a", "b", "c", "d", "e"] }));
    expect(facts.players.map((p) => p.id)).toContain("e");

    const standings = computeStandings({
      players: facts.players.map((p) => ({
        id: p.id,
        name: p.name,
        rating: p.rating,
        is_active: p.is_active,
      })),
      rounds: facts.rounds.map((r) => ({
        round_number: r.round_number,
        is_scored: r.is_scored,
        pairings: r.pairings.map((p) => ({
          white_player_id: p.white_player_id,
          black_player_id: p.black_player_id,
          is_bye: p.is_bye,
          result_code: p.result_code,
        })),
      })),
      tiebreakOrder: ["buchholz"],
    } as StandingsInput);
    const e = standings.rows.find((r) => r.player_id === "e")!;
    expect(e.score).toBe(0);
    expect(e.gamesPlayed).toBe(0);
  });

  it("keeps a player visible once they appear in a generated round (history is never rewritten)", () => {
    const facts = buildPublicFacts(publicData({ checkedInPlayerIds: [] }));
    // a–d played round 1, so they remain visible even with attendance cleared.
    expect(facts.players.map((p) => p.id).sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("falls back to the enrolment pool for tournaments without registrations", () => {
    const facts = buildPublicFacts(publicData({ usesCheckIn: false, checkedInPlayerIds: [] }));
    expect(facts.players).toHaveLength(5);
  });

  it("exposes no PII in the public projection", () => {
    const facts = buildPublicFacts(publicData());
    const serialized = JSON.stringify(facts);
    for (const leak of [
      "email",
      "phone",
      "payment",
      "registration_id",
      "answers",
      "public_token",
    ]) {
      expect(serialized).not.toContain(leak);
    }
    for (const player of facts.players) {
      expect(Object.keys(player).sort()).toEqual([
        // club_name is a non-PII display attribute (Player display setting).
        "club_name",
        "federation",
        "id",
        "is_active",
        "name",
        "rating",
        "registration_number",
        "seed",
      ]);
    }
  });
});

// ---------------------------------------------------------------------------
// 6 & 7. Server authority, concurrency, stale state
// ---------------------------------------------------------------------------

describe("Sprint 7 · check-in writes stay server-authoritative", () => {
  it("re-validates eligibility on write: a stale preview cannot check in an unpaid player", async () => {
    const log: WriteLog = { upserts: [] };
    const outcome = await performCheckIn(
      checkInClient(
        registrationRow({ registration_payments: [{ status: "pending_verification" }] }),
        log,
      ),
      { tournament_id: TOURNAMENT, registration_id: "reg-1", method: "manual" },
      USER,
    );
    expect(outcome.kind).toBe("error");
    expect(log.upserts).toHaveLength(0);
  });

  it("rejects a pass belonging to another tournament", async () => {
    const log: WriteLog = { upserts: [] };
    const outcome = await performCheckIn(
      checkInClient(registrationRow({ tournament_id: "other" }), log),
      { tournament_id: TOURNAMENT, registration_id: "reg-1", method: "manual" },
      USER,
    );
    expect(outcome).toMatchObject({ kind: "error", reason: "wrong_tournament" });
    expect(log.upserts).toHaveLength(0);
  });

  it("writes attendance through a 1:1 upsert so two operators cannot duplicate a row", async () => {
    const log: WriteLog = { upserts: [] };
    await performCheckIn(
      checkInClient(registrationRow(), log),
      { tournament_id: TOURNAMENT, registration_id: "reg-1", method: "qr" },
      USER,
    );
    await performCheckIn(
      checkInClient(registrationRow(), log),
      { tournament_id: TOURNAMENT, registration_id: "reg-1", method: "manual" },
      USER,
    );
    expect(log.upserts).toHaveLength(2);
    for (const write of log.upserts) {
      expect(write.onConflict).toBe("registration_id");
      expect(write.rows[0]).toMatchObject({ registration_id: "reg-1", checked_in: true });
    }
  });

  it("a second check-in of an already present player is reported, not duplicated", async () => {
    const log: WriteLog = { upserts: [] };
    const outcome = await performCheckIn(
      checkInClient(
        registrationRow({
          registration_checkins: [
            {
              checked_in: true,
              checked_in_at: "2026-08-08T09:00:00Z",
              checked_in_by: USER,
              method: "qr",
            },
          ],
        }),
        log,
      ),
      { tournament_id: TOURNAMENT, registration_id: "reg-1", method: "manual" },
      USER,
    );
    expect(outcome.kind).toBe("already_checked_in");
    expect(log.upserts).toHaveLength(0);
  });

  it("bulk check-in validates each registration individually", async () => {
    const log: WriteLog = { upserts: [] };
    const results = await performBulkCheckIn(
      checkInClient(registrationRow({ status: "cancelled" }), log),
      { tournament_id: TOURNAMENT, registration_ids: ["reg-1"], method: "manual" },
      USER,
    );
    expect(results[0]).toMatchObject({ status: "skipped", reason: "cancelled" });
    expect(log.upserts).toHaveLength(0);
  });

  it("bulk check-in reports unknown ids instead of trusting client input", async () => {
    const log: WriteLog = { upserts: [] };
    const results = await performBulkCheckIn(
      checkInClient(null, log),
      { tournament_id: TOURNAMENT, registration_ids: ["not-a-registration"], method: "manual" },
      USER,
    );
    expect(results[0]).toMatchObject({ status: "skipped", reason: "unknown_token" });
    expect(log.upserts).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 8. Database assumptions
// ---------------------------------------------------------------------------

function sql(path: string): string {
  return readFileSync(new URL(`../../db/migrations/${path}`, import.meta.url), "utf8");
}

describe("Sprint 7 · database assumptions", () => {
  it("payment_status enum is exactly submitted | pending_verification | approved | rejected", () => {
    const body = sql("20260803000800_payment_foundation.sql");
    const match = /create type public\.payment_status as enum \(([^)]*)\)/.exec(body);
    expect(match).not.toBeNull();
    const values = [...match![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(values).toEqual(["submitted", "pending_verification", "approved", "rejected"]);
    expect(values).not.toContain("waived");
  });

  it("the TypeScript settled-payment list mirrors the enum (no second rule)", () => {
    expect([...SETTLED_PAYMENT_STATUSES]).toEqual(["approved"]);
  });

  it("registration_checkins keeps a 1:1 unique registration and no anon grant", () => {
    const body = sql("20260826000000_registration_checkins.sql");
    expect(body).toMatch(/registration_id uuid not null unique/);
    expect(body).toMatch(/enable row level security/);
    expect(body).toMatch(
      /grant select, insert, update, delete on public\.registration_checkins to authenticated/,
    );
    expect(body).not.toMatch(/grant[^\n]*registration_checkins to anon/);
  });

  it("the public participant RPC returns only player_id and mirrors the eligibility rule", () => {
    const body = sql("20260827000000_public_tournament_checked_in.sql");
    expect(body).toMatch(/returns table \(player_id uuid\)/);
    expect(body).toMatch(/c\.checked_in = true/);
    expect(body).toMatch(/r\.status in \('approved', 'checked_in'\)/);
    expect(body).toMatch(/pay\.status is null or pay\.status = 'approved'/);
    expect(body).not.toMatch(/'waived'/);
    for (const column of ["email", "phone", "answers", "full_name", "amount"]) {
      expect(body.includes(`r.${column}`)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// 9. Failure states
// ---------------------------------------------------------------------------

describe("Sprint 7 · failure messaging", () => {
  it("explains the real reason without leaking internals", () => {
    expect(SCAN_ERROR_MESSAGES.payment_pending).toMatch(/Payment hasn't been approved/);
    expect(SCAN_ERROR_MESSAGES.cancelled).toMatch(/cancelled or withdrawn/);
    expect(SCAN_ERROR_MESSAGES.not_confirmed).toMatch(/isn't confirmed yet/);
    expect(NO_CHECKED_IN_PLAYERS_MESSAGE).toMatch(/marked not checked in/);
    for (const message of Object.values(SCAN_ERROR_MESSAGES)) {
      expect(message).not.toMatch(/supabase|postgres|RLS|constraint|null value/i);
    }
  });
});
