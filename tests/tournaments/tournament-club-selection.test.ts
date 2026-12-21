import { describe, expect, it } from "vitest";
import { togglePlayerSelection, toggleVisiblePlayers } from "@/lib/players/selection";

describe("tournament players club selection", () => {
  it("keeps saved player IDs selected together without requiring registration IDs", () => {
    const selected = togglePlayerSelection(new Set(["player-1"]), "player-2");
    expect([...selected]).toEqual(["player-1", "player-2"]);
    expect(selected.has("registration-1")).toBe(false);
  });

  it("clears only visible selected players when selecting all again", () => {
    const selected = toggleVisiblePlayers(new Set(["player-1", "player-2", "hidden"]), [
      "player-1",
      "player-2",
    ]);
    expect([...selected]).toEqual(["hidden"]);
  });
});
