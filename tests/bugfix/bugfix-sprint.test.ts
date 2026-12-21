import { describe, expect, it } from "vitest";
import {
  canDeletePlayer,
  deletionBlockedMessage,
  NO_REFERENCES,
} from "@/services/player/player-references";
import { clubKey, distinctClubNames, importPlayersCsv } from "@/lib/csv/players-csv";
import { membershipSchema } from "@/services/club/clubs.schema";
import { canUnlockResults, deriveRoundPhase } from "@/services/round/rounds.schema";
import { applyOptimisticResult, type RoundDetail } from "@/services/round/rounds.mappers";
import { shortcutFor } from "@/components/rounds/PairingsTable";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("bug fix 1 — player deletion vs archiving", () => {
  it("allows deleting a player that never participated", () => {
    expect(canDeletePlayer(NO_REFERENCES)).toBe(true);
    expect(deletionBlockedMessage("Ada", NO_REFERENCES)).toBeNull();
  });

  it("blocks deletion and suggests archiving once history exists", () => {
    const msg = deletionBlockedMessage("Ada", { pairings: 3, enrollments: 1, roundStates: 2 });
    expect(msg).toContain("3 pairing(s)");
    expect(msg).toContain("1 tournament roster(s)");
    expect(msg).toContain("Archive");
  });

  it("blocks deletion when only an enrolment exists", () => {
    expect(canDeletePlayer({ pairings: 0, enrollments: 1, roundStates: 0 })).toBe(false);
  });
});

describe("bug fix 2 — club membership payload", () => {
  it("accepts the payload shape the detail page now sends", () => {
    const parsed = membershipSchema.safeParse({
      club_id: uuid(1),
      player_ids: [uuid(2), uuid(3)],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects the old buggy payload that used `id`", () => {
    const parsed = membershipSchema.safeParse({ id: uuid(1), player_ids: [uuid(2)] });
    expect(parsed.success).toBe(false);
  });
});

describe("bug fix 3 — unlocking results for a completed round", () => {
  const base = { published_at: "2026-07-01T00:00:00Z", pairing_count: 4, has_manual_edits: false };

  it("only a completed round can be unlocked", () => {
    expect(canUnlockResults(deriveRoundPhase({ ...base, status: "completed" }))).toBe(true);
    expect(canUnlockResults(deriveRoundPhase({ ...base, status: "in_progress" }))).toBe(false);
    expect(canUnlockResults(deriveRoundPhase({ ...base, status: "paired" }))).toBe(false);
    expect(canUnlockResults(deriveRoundPhase({ ...base, status: "pending" }))).toBe(false);
  });
});

describe("bug fix 4 — CSV club resolution", () => {
  const csv = [
    "name,rating,club",
    "Ada Lovelace,2100,Riverside CC",
    "Alan Turing,2300,riverside cc",
    "Emmy Noether,2200,Hilltop Chess",
    "Grace Hopper,2000,",
  ].join("\n");

  it("carries the club name through the parser", () => {
    const parsed = importPlayersCsv(csv);
    expect(parsed.errors).toEqual([]);
    expect(parsed.valid).toHaveLength(4);
    expect(parsed.valid[0].club_name).toBe("Riverside CC");
    expect(parsed.valid[3].club_name).toBeNull();
  });

  it("de-duplicates club names case-insensitively", () => {
    const names = distinctClubNames(importPlayersCsv(csv).valid);
    expect(names).toEqual(["Riverside CC", "Hilltop Chess"]);
    expect(clubKey("  Riverside   CC ")).toBe("riverside cc");
  });

  it("still reports invalid rows", () => {
    const parsed = importPlayersCsv("name,rating\n,1200\nBob,abc");
    expect(parsed.valid).toHaveLength(0);
    expect(parsed.errors).toHaveLength(2);
  });
});

describe("bug fix 5 — fast result entry", () => {
  const rounds: RoundDetail[] = [
    {
      id: uuid(10),
      tournament_id: uuid(11),
      round_number: 1,
      status: "in_progress",
      published_at: "2026-07-01T00:00:00Z",
      completed_at: null,
      bye_player_id: null,
      created_at: "2026-07-01T00:00:00Z",
      phase: "in_progress",
      pairings: [
        {
          id: uuid(20),
          board_number: 1,
          white_player_id: uuid(30),
          black_player_id: uuid(31),
          is_manual: false,
          is_bye: false,
          white: { id: uuid(30), name: "Ada", rating: 2100 },
          black: { id: uuid(31), name: "Alan", rating: 2300 },
          result: null,
        },
        {
          id: uuid(21),
          board_number: 2,
          white_player_id: uuid(32),
          black_player_id: uuid(33),
          is_manual: false,
          is_bye: false,
          white: { id: uuid(32), name: "Emmy", rating: 2200 },
          black: { id: uuid(33), name: "Grace", rating: 2000 },
          result: null,
        },
      ],
    },
  ];

  it("maps keyboard shortcuts to result codes", () => {
    expect(shortcutFor("1")).toBe("1-0");
    expect(shortcutFor("W")).toBe("1-0");
    expect(shortcutFor("2")).toBe("0.5-0.5");
    expect(shortcutFor("=")).toBe("0.5-0.5");
    expect(shortcutFor("3")).toBe("0-1");
    expect(shortcutFor("x")).toBeNull();
  });

  it("applies an optimistic result without mutating the cache snapshot", () => {
    const next = applyOptimisticResult(rounds, uuid(20), "0.5-0.5");
    expect(rounds[0].pairings[0].result).toBeNull();
    expect(next[0].pairings[0].result).toEqual({
      id: `optimistic:${uuid(20)}`,
      result_code: "0.5-0.5",
      white_score: 0.5,
    });
    expect(next[0].pairings[1].result).toBeNull();
  });

  it("derives white_score from the code", () => {
    expect(applyOptimisticResult(rounds, uuid(21), "1-0")[0].pairings[1].result?.white_score).toBe(
      1,
    );
    expect(applyOptimisticResult(rounds, uuid(21), "0-1")[0].pairings[1].result?.white_score).toBe(
      0,
    );
  });

  it("leaves unrelated rounds untouched by identity", () => {
    const next = applyOptimisticResult(rounds, "missing-id", "1-0");
    expect(next[0]).toBe(rounds[0]);
  });
});
