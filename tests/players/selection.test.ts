import { describe, expect, it } from "vitest";
import { togglePlayerSelection, toggleVisiblePlayers } from "@/lib/players/selection";

describe("Players multiple selection", () => {
  it("selects multiple players and deselects one without losing the others", () => {
    const first = togglePlayerSelection(new Set(), "player-1");
    const both = togglePlayerSelection(first, "player-2");
    expect([...both]).toEqual(["player-1", "player-2"]);
    expect([...togglePlayerSelection(both, "player-1")]).toEqual(["player-2"]);
  });

  it("selects all visible players and preserves selections outside the search", () => {
    const all = toggleVisiblePlayers(new Set(["hidden-player"]), ["player-1", "player-2"]);
    expect([...all]).toEqual(["hidden-player", "player-1", "player-2"]);
    expect([...toggleVisiblePlayers(all, ["player-1", "player-2"])]).toEqual(["hidden-player"]);
  });
});
