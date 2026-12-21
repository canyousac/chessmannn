import { describe, expect, it } from "vitest";
import {
  canComplete,
  canEnterResults,
  deriveRoundPhase,
  isRoundLocked,
} from "@/services/round/rounds.schema";

function phase(
  status: "pending" | "paired" | "in_progress" | "completed",
  published: boolean,
  pairing_count = 4,
) {
  return deriveRoundPhase({
    status,
    published_at: published ? new Date().toISOString() : null,
    pairing_count,
    has_manual_edits: false,
  });
}

describe("round lifecycle transitions", () => {
  it("only completes a round that is in progress", () => {
    expect(canComplete(phase("in_progress", true))).toBe(true);
    expect(canComplete(phase("paired", true))).toBe(false);
    expect(canComplete(phase("completed", true))).toBe(false);
    expect(canComplete(phase("pending", false))).toBe(false);
  });

  it("allows result entry while in progress; blocks pending/paired", () => {
    expect(canEnterResults(phase("in_progress", true))).toBe(true);
    expect(canEnterResults(phase("paired", true))).toBe(false);
    // Completed passes the phase predicate but the service adds an
    // explicit completed-round lock; see assertRoundAcceptsResults.
  });

  it("locks a completed or published round to editors", () => {
    expect(isRoundLocked(phase("in_progress", true))).toBe(true);
    expect(isRoundLocked(phase("completed", true))).toBe(true);
    expect(isRoundLocked(phase("paired", false))).toBe(false);
  });
});
