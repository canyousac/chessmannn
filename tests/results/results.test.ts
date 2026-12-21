import { describe, expect, it } from "vitest";
import {
  PLAYABLE_RESULT_CODES,
  validateResultForPairing,
  recordResultSchema,
  bulkRecordResultsSchema,
} from "@/services/result/results.schema";
import { whiteScoreFor } from "@/services/round/rounds.schema";
import { isRoundFullyResulted } from "@/services/round/completion.functions";

const bye = {
  id: "p1",
  is_bye: true,
  white_player_id: "w",
  black_player_id: null,
};
const played = {
  id: "p2",
  is_bye: false,
  white_player_id: "w",
  black_player_id: "b",
};

describe("validateResultForPairing", () => {
  it("accepts bye/unplayed on a bye pairing", () => {
    expect(validateResultForPairing(bye, "bye")).toBeNull();
    expect(validateResultForPairing(bye, "unplayed")).toBeNull();
  });
  it("rejects a played code on a bye pairing", () => {
    expect(validateResultForPairing(bye, "1-0")).toMatch(/bye/i);
    expect(validateResultForPairing(bye, "forfeit_w")).toMatch(/bye/i);
  });
  it("rejects a bye result on a played pairing", () => {
    expect(validateResultForPairing(played, "bye")).toMatch(/bye/i);
  });
  it("accepts every playable code on a played pairing", () => {
    for (const c of PLAYABLE_RESULT_CODES) {
      expect(validateResultForPairing(played, c)).toBeNull();
    }
  });
  it("rejects a played pairing missing a black player", () => {
    expect(validateResultForPairing({ ...played, black_player_id: null }, "1-0")).toMatch(
      /both players/i,
    );
  });
});

describe("whiteScoreFor", () => {
  it("maps every result code to a legal white score", () => {
    expect(whiteScoreFor("1-0")).toBe(1);
    expect(whiteScoreFor("0-1")).toBe(0);
    expect(whiteScoreFor("0.5-0.5")).toBe(0.5);
    expect(whiteScoreFor("bye")).toBe(1);
    expect(whiteScoreFor("forfeit_w")).toBe(0);
    expect(whiteScoreFor("forfeit_b")).toBe(1);
    expect(whiteScoreFor("unplayed")).toBe(0);
  });
});

describe("recordResultSchema", () => {
  it("accepts a valid payload", () => {
    const parsed = recordResultSchema.parse({
      pairing_id: "11111111-1111-1111-1111-111111111111",
      result_code: "1-0",
    });
    expect(parsed.result_code).toBe("1-0");
  });
  it("rejects an unknown result code", () => {
    expect(() =>
      recordResultSchema.parse({
        pairing_id: "11111111-1111-1111-1111-111111111111",
        result_code: "bogus",
      }),
    ).toThrow();
  });
  it("rejects a non-uuid pairing id", () => {
    expect(() =>
      recordResultSchema.parse({ pairing_id: "not-a-uuid", result_code: "1-0" }),
    ).toThrow();
  });
});

describe("bulkRecordResultsSchema", () => {
  it("requires at least one entry", () => {
    expect(() =>
      bulkRecordResultsSchema.parse({
        round_id: "11111111-1111-1111-1111-111111111111",
        results: [],
      }),
    ).toThrow();
  });
});

describe("isRoundFullyResulted", () => {
  it("is false for an empty round", () => {
    expect(isRoundFullyResulted([])).toBe(false);
  });
  it("is false when any board is missing", () => {
    expect(isRoundFullyResulted([{ result: null }, { result: { result_code: "1-0" } }])).toBe(
      false,
    );
  });
  it("is true when every board carries a result", () => {
    expect(
      isRoundFullyResulted([
        { result: { result_code: "1-0" } },
        { result: { result_code: "0-1" } },
      ]),
    ).toBe(true);
  });
});
