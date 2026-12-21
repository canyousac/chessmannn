import { describe, expect, it } from "vitest";
import { isFirstUseEmpty } from "@/lib/tournaments/first-use-empty";

const base = { loading: false, error: false, narrowed: false };

describe("tournaments first-use view", () => {
  it("keeps events visible when no tournaments remain", () => {
    expect(isFirstUseEmpty({ ...base, tournamentCount: 0, eventCount: 2 })).toBe(false);
  });
  it("shows only when there are no tournaments and no events", () => {
    expect(isFirstUseEmpty({ ...base, tournamentCount: 0, eventCount: 0 })).toBe(true);
  });
  it("is hidden while loading", () => {
    expect(isFirstUseEmpty({ ...base, loading: true, tournamentCount: 0, eventCount: 0 })).toBe(
      false,
    );
  });
});
