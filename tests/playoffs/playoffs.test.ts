/**
 * Phase 14 regression tests — Playoff Engine (ADR-0018).
 *
 * Covers the pure bracket builder (seeding, byes, determinism), progression
 * (advance, draw/replay, clear, champion), report models, the create schema,
 * and the schema/RLS contract expressed in the migration.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  bracketSizeFor,
  buildBracket,
  playoffRecommended,
  roundLabelsFor,
  seedOrder,
  tiedForFirst,
} from "@/services/playoffs/bracket-builder";
import {
  applyResult,
  bracketChampion,
  clearResult,
  deriveRoundStatus,
  isBracketComplete,
  isPlayable,
  winnerOf,
  type ProgressMatch,
} from "@/services/playoffs/progress-playoff";
import { buildPlayoffBundle } from "@/services/playoffs/playoffs.mappers";
import {
  createPlayoffSchema,
  recordPlayoffResultSchema,
} from "@/services/playoffs/playoffs.schema";
import {
  buildPlayoffBracketReport,
  buildPlayoffSummaryReport,
} from "@/lib/reports/playoff-reports";
import type { PlayoffBundle } from "@/services/playoffs/playoffs.types";

const MIGRATION = readFileSync(
  resolve(process.cwd(), "db/migrations/20260729001600_playoffs.sql"),
  "utf8",
);

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// ---------------------------------------------------------------------------
// Bracket builder
// ---------------------------------------------------------------------------

describe("bracket builder", () => {
  it("rounds the bracket up to a power of two", () => {
    expect(bracketSizeFor(2)).toBe(2);
    expect(bracketSizeFor(3)).toBe(4);
    expect(bracketSizeFor(4)).toBe(4);
    expect(bracketSizeFor(5)).toBe(8);
    expect(bracketSizeFor(8)).toBe(8);
  });

  it("uses standard seed order so the top seeds only meet in the final", () => {
    expect(seedOrder(2)).toEqual([1, 2]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });

  it("labels rounds backwards from the final", () => {
    expect(roundLabelsFor(1)).toEqual(["Final"]);
    expect(roundLabelsFor(3)).toEqual(["Quarterfinal", "Semifinal", "Final"]);
  });

  it("builds a two-player final", () => {
    const plan = buildBracket(2);
    expect(plan.bracketSize).toBe(2);
    expect(plan.numRounds).toBe(1);
    expect(plan.matches).toHaveLength(1);
    const final = plan.matches[0];
    expect(final.white_seed).toBe(1);
    expect(final.black_seed).toBe(2);
    expect(final.next_key).toBeNull();
    expect(final.is_bye).toBe(false);
  });

  it("builds a four-player bracket with 1v4 / 2v3 and a final", () => {
    const plan = buildBracket(4);
    expect(plan.numRounds).toBe(2);
    const r1 = plan.matches.filter((m) => m.round_number === 1);
    expect(r1.map((m) => [m.white_seed, m.black_seed])).toEqual([
      [1, 4],
      [2, 3],
    ]);
    expect(r1.every((m) => m.next_key === "r2-m1")).toBe(true);
    expect(r1.map((m) => m.next_slot)).toEqual(["white", "black"]);
    const final = plan.matches.find((m) => m.round_number === 2)!;
    expect(final.white_seed).toBeNull();
    expect(final.black_seed).toBeNull();
  });

  it("gives the top seeds byes in a six-player bracket", () => {
    const plan = buildBracket(6);
    expect(plan.bracketSize).toBe(8);
    expect(plan.numRounds).toBe(3);

    const byes = plan.matches.filter((m) => m.is_bye);
    expect(byes).toHaveLength(2);
    expect(byes.map((m) => m.white_seed ?? m.black_seed).sort()).toEqual([1, 2]);

    // Seeds 1 and 2 are pre-placed in the semifinals.
    const semis = plan.matches.filter((m) => m.round_number === 2);
    const placed = semis.flatMap((m) => [m.white_seed, m.black_seed]).filter((s) => s !== null);
    expect(placed.sort()).toEqual([1, 2]);

    // Real games: 4v5 and 3v6.
    const played = plan.matches
      .filter((m) => m.round_number === 1 && !m.is_bye)
      .map((m) => [m.white_seed, m.black_seed]);
    expect(played).toEqual([
      [4, 5],
      [3, 6],
    ]);
  });

  it("builds a full eight-player bracket wired to a single final", () => {
    const plan = buildBracket(8);
    expect(plan.matches).toHaveLength(7);
    expect(plan.matches.filter((m) => m.is_bye)).toHaveLength(0);
    expect(plan.matches.filter((m) => m.next_key === null)).toHaveLength(1);
    expect(plan.matches.filter((m) => m.round_number === 1)).toHaveLength(4);
  });

  it("is deterministic", () => {
    expect(buildBracket(6)).toEqual(buildBracket(6));
  });

  it("rejects unsupported player counts", () => {
    expect(() => buildBracket(1)).toThrow(/2–8/);
    expect(() => buildBracket(9)).toThrow(/2–8/);
    expect(() => buildBracket(2.5)).toThrow(/whole number/);
  });

  it("finds the players tied for first and recommends a playoff", () => {
    const rows = [
      { player_id: "a", score: 5 },
      { player_id: "b", score: 5 },
      { player_id: "c", score: 4 },
    ];
    expect(tiedForFirst(rows).map((r) => r.player_id)).toEqual(["a", "b"]);
    expect(playoffRecommended(rows)).toBe(true);
    expect(playoffRecommended([{ player_id: "a", score: 5 }])).toBe(false);
    expect(tiedForFirst([])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Progression
// ---------------------------------------------------------------------------

function match(over: Partial<ProgressMatch> & { id: string }): ProgressMatch {
  return {
    round_number: 1,
    board_number: 1,
    white_player_id: null,
    black_player_id: null,
    result: null,
    winner_player_id: null,
    next_match_id: null,
    next_slot: null,
    is_bye: false,
    replay_count: 0,
    ...over,
  };
}

/** 4-player bracket: two semifinals feeding one final. */
function fourPlayerBracket(): ProgressMatch[] {
  return [
    match({
      id: "s1",
      board_number: 1,
      white_player_id: "p1",
      black_player_id: "p4",
      next_match_id: "f",
      next_slot: "white",
    }),
    match({
      id: "s2",
      board_number: 2,
      white_player_id: "p2",
      black_player_id: "p3",
      next_match_id: "f",
      next_slot: "black",
    }),
    match({ id: "f", round_number: 2 }),
  ];
}

describe("playoff progression", () => {
  it("maps results to the winning side", () => {
    const m = match({ id: "m", white_player_id: "w", black_player_id: "b" });
    expect(winnerOf(m, "white_win")).toBe("w");
    expect(winnerOf(m, "black_win")).toBe("b");
    expect(winnerOf(m, "draw")).toBeNull();
  });

  it("only plays matches with both seats filled", () => {
    expect(isPlayable(match({ id: "m", white_player_id: "w", black_player_id: "b" }))).toBe(true);
    expect(isPlayable(match({ id: "m", white_player_id: "w" }))).toBe(false);
    expect(
      isPlayable(match({ id: "m", white_player_id: "w", black_player_id: "b", is_bye: true })),
    ).toBe(false);
  });

  it("advances the winner into exactly one downstream slot", () => {
    const out = applyResult(fourPlayerBracket(), "s1", "white_win");
    expect(out.replayRequired).toBe(false);
    expect(out.winner_player_id).toBe("p1");
    expect(out.champion_player_id).toBeNull();
    expect(out.patches).toEqual([
      { id: "s1", result: "white_win", winner_player_id: "p1" },
      { id: "f", white_player_id: "p1" },
    ]);
  });

  it("keeps a draw undecided and asks for a replay", () => {
    const out = applyResult(fourPlayerBracket(), "s2", "draw");
    expect(out.replayRequired).toBe(true);
    expect(out.winner_player_id).toBeNull();
    expect(out.patches).toEqual([
      { id: "s2", result: "draw", winner_player_id: null, replay_count: 1 },
    ]);
  });

  it("crowns the champion when the final resolves", () => {
    let matches = fourPlayerBracket();
    const apply = (id: string, result: "white_win" | "black_win" | "draw") => {
      const out = applyResult(matches, id, result);
      matches = matches.map((m) => {
        const patch = out.patches.find((p) => p.id === m.id);
        return patch ? { ...m, ...patch } : m;
      });
      return out;
    };

    apply("s1", "white_win");
    apply("s2", "black_win");
    expect(matches.find((m) => m.id === "f")).toMatchObject({
      white_player_id: "p1",
      black_player_id: "p3",
    });

    const out = apply("f", "black_win");
    expect(out.champion_player_id).toBe("p3");
    expect(out.isComplete).toBe(true);
    expect(bracketChampion(matches)).toBe("p3");
    expect(isBracketComplete(matches)).toBe(true);
  });

  it("invalidates a downstream result when a slot is refilled", () => {
    const matches = fourPlayerBracket().map((m) =>
      m.id === "f"
        ? {
            ...m,
            white_player_id: "p1",
            black_player_id: "p3",
            result: "white_win" as const,
            winner_player_id: "p1",
          }
        : m,
    );
    const out = applyResult(matches, "s1", "black_win");
    expect(out.patches).toContainEqual({
      id: "f",
      white_player_id: "p4",
      result: null,
      winner_player_id: null,
    });
  });

  it("refuses results on byes and undecided slots", () => {
    const byeBracket = [match({ id: "b1", white_player_id: "p1", is_bye: true })];
    expect(() => applyResult(byeBracket, "b1", "white_win")).toThrow(/bye/i);
    expect(() => applyResult(fourPlayerBracket(), "f", "white_win")).toThrow(/Both players/);
    expect(() => applyResult(fourPlayerBracket(), "nope", "draw")).toThrow(/not found/);
  });

  it("clears a result and empties the slot it filled", () => {
    const matches = fourPlayerBracket().map((m) =>
      m.id === "s1" ? { ...m, result: "white_win" as const, winner_player_id: "p1" } : m,
    );
    expect(clearResult(matches, "s1")).toEqual([
      { id: "s1", result: null, winner_player_id: null },
      { id: "f", white_player_id: null, result: null, winner_player_id: null },
    ]);
  });

  it("derives round status from its matches", () => {
    const bracket = fourPlayerBracket();
    expect(deriveRoundStatus(bracket.filter((m) => m.round_number === 1))).toBe("paired");
    expect(deriveRoundStatus([match({ id: "f", round_number: 2 })])).toBe("pending");
    expect(
      deriveRoundStatus([
        match({
          id: "s1",
          white_player_id: "a",
          black_player_id: "b",
          result: "draw",
          replay_count: 1,
        }),
      ]),
    ).toBe("in_progress");
    expect(
      deriveRoundStatus([
        match({ id: "s1", white_player_id: "a", black_player_id: "b", winner_player_id: "a" }),
      ]),
    ).toBe("completed");
    expect(deriveRoundStatus([match({ id: "b", white_player_id: "a", is_bye: true })])).toBe(
      "completed",
    );
  });
});

// ---------------------------------------------------------------------------
// Mappers + reports
// ---------------------------------------------------------------------------

function bundleFixture(): PlayoffBundle {
  return buildPlayoffBundle({
    playoff: {
      id: "pl1",
      tournament_id: "t1",
      name: "Blitz Playoff",
      type: "single_elimination",
      purpose: "champion",
      status: "completed",
      bracket_size: 2,
      num_rounds: 1,
      champion_player_id: "p2",
      notes: null,
      created_at: "2026-01-01T00:00:00Z",
      completed_at: "2026-01-01T01:00:00Z",
    },
    players: [
      { id: "pp2", player_id: "p2", seed: 2, tournament_score: "5.00" },
      { id: "pp1", player_id: "p1", seed: 1, tournament_score: 5 },
    ],
    rounds: [{ id: "r1", round_number: 1, label: "Final" }],
    matches: [
      {
        id: "m1",
        playoff_round_id: "r1",
        board_number: 1,
        white_player_id: "p1",
        black_player_id: "p2",
        result: "black_win",
        winner_player_id: "p2",
        next_match_id: null,
        next_slot: null,
        is_bye: false,
        replay_count: 1,
      },
    ],
    playerInfo: new Map([
      ["p1", { name: "Alice", rating: 2100 }],
      ["p2", { name: "Bob", rating: 2050 }],
    ]),
  });
}

describe("playoff bundle mapper", () => {
  it("sorts by seed, resolves names and derives round status", () => {
    const bundle = bundleFixture();
    expect(bundle.players.map((p) => p.seed)).toEqual([1, 2]);
    expect(bundle.players.map((p) => p.name)).toEqual(["Alice", "Bob"]);
    expect(bundle.players[1].tournament_score).toBe(5);
    expect(bundle.rounds[0].status).toBe("completed");
    expect(bundle.rounds[0].matches[0].round_number).toBe(1);
    expect(bundle.champion_name).toBe("Bob");
  });
});

describe("playoff reports", () => {
  it("builds a bracket report with aligned rows", () => {
    const table = buildPlayoffBracketReport(bundleFixture());
    expect(table.id).toBe("playoff-bracket");
    for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
    expect(table.rows[0]).toEqual(["Final", 1, "Alice (#1)", "Bob (#2)", "0-1", "Bob"]);
    expect(table.footnotes.join(" ")).toMatch(/do not affect tournament standings/);
    expect(table.footnotes.join(" ")).toMatch(/replayed/);
  });

  it("summarises the Swiss leaders and the playoff champion", () => {
    const table = buildPlayoffSummaryReport(bundleFixture(), [
      { name: "Alice", score: 5 },
      { name: "Bob", score: 5 },
    ]);
    expect(table.id).toBe("playoff-summary");
    expect(table.rows).toContainEqual(["Swiss leader(s)", "Alice / Bob"]);
    expect(table.rows).toContainEqual(["Decided by", "Playoff"]);
    expect(table.rows).toContainEqual(["Playoff champion", "Bob"]);
    for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
  });

  it("reports tiebreaks when only one player led", () => {
    const table = buildPlayoffSummaryReport(bundleFixture(), [{ name: "Alice", score: 5 }]);
    expect(table.rows).toContainEqual(["Decided by", "Tiebreaks"]);
  });
});

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

describe("playoff schemas", () => {
  it("accepts a valid single-elimination create payload", () => {
    const parsed = createPlayoffSchema.parse({
      tournament_id: UUID(1),
      player_ids: [UUID(2), UUID(3)],
    });
    expect(parsed.type).toBe("single_elimination");
    expect(parsed.purpose).toBe("champion");
  });

  it("rejects too few, too many and duplicate players", () => {
    expect(() =>
      createPlayoffSchema.parse({ tournament_id: UUID(1), player_ids: [UUID(2)] }),
    ).toThrow();
    expect(() =>
      createPlayoffSchema.parse({
        tournament_id: UUID(1),
        player_ids: Array.from({ length: 9 }, (_, i) => UUID(i + 2)),
      }),
    ).toThrow();
    expect(() =>
      createPlayoffSchema.parse({ tournament_id: UUID(1), player_ids: [UUID(2), UUID(2)] }),
    ).toThrow(/Duplicate/);
  });

  it("reserves unimplemented playoff types", () => {
    expect(() =>
      createPlayoffSchema.parse({
        tournament_id: UUID(1),
        type: "double_elimination",
        player_ids: [UUID(2), UUID(3)],
      }),
    ).toThrow();
  });

  it("supports every purpose", () => {
    for (const purpose of ["champion", "qualifier", "placement", "custom"]) {
      expect(
        createPlayoffSchema.parse({
          tournament_id: UUID(1),
          purpose,
          player_ids: [UUID(2), UUID(3)],
        }).purpose,
      ).toBe(purpose);
    }
  });

  it("validates result payloads", () => {
    expect(recordPlayoffResultSchema.parse({ match_id: UUID(4), result: "draw" }).result).toBe(
      "draw",
    );
    expect(() => recordPlayoffResultSchema.parse({ match_id: UUID(4), result: "1-0" })).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Migration contract
// ---------------------------------------------------------------------------

describe("playoff migration", () => {
  it("creates the four playoff tables", () => {
    for (const table of ["playoffs", "playoff_players", "playoff_rounds", "playoff_matches"]) {
      expect(MIGRATION).toContain(`create table public.${table} (`);
      expect(MIGRATION).toContain(`alter table public.${table} enable row level security`);
      expect(MIGRATION).toContain(
        `grant select, insert, update, delete on public.${table} to authenticated`,
      );
      expect(MIGRATION).toContain(`grant select on public.${table} to anon`);
      expect(MIGRATION).toContain(`grant all on public.${table} to service_role`);
    }
  });

  it("adds the purpose enum and one bracket per purpose", () => {
    expect(MIGRATION).toContain(
      "create type public.playoff_purpose as enum ('champion', 'qualifier', 'placement', 'custom')",
    );
    expect(MIGRATION).toContain("unique (tournament_id, purpose)");
  });

  it("scopes every write through can_write_tournament", () => {
    expect(MIGRATION).toContain("public.can_write_tournament");
    expect(MIGRATION).toContain("public.can_read_tournament");
    const writePolicies = MIGRATION.match(/for (insert|update|delete)/g) ?? [];
    expect(writePolicies.length).toBe(12); // 3 write policies × 4 tables
  });

  it("is additive: it never alters an existing tournament table", () => {
    for (const table of ["tournaments", "rounds", "pairings", "results", "tournament_players"]) {
      expect(MIGRATION).not.toContain(`alter table public.${table}`);
      expect(MIGRATION).not.toContain(`drop table public.${table};`);
    }
  });

  it("keeps bracket slots nullable so undecided matches are representable", () => {
    expect(MIGRATION).toContain(
      "white_player_id uuid references public.players(id) on delete set null",
    );
    expect(MIGRATION).toContain("next_slot text check (next_slot in ('white', 'black'))");
    expect(MIGRATION).toContain("replay_count int not null default 0");
  });
});
