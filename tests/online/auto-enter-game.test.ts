import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { shouldAutoEnterGame } from "@/lib/online/pairing";

const lobby = readFileSync("src/components/online/OnlineTournamentLobby.tsx", "utf8");
const play = readFileSync("src/routes/_authenticated/tournaments_.$slug.play.tsx", "utf8");
const panel = readFileSync("src/components/online/LiveGamePanel.tsx", "utf8");
const gameFns = readFileSync("src/services/online/boardGame.functions.ts", "utf8");

describe("automatic entry into the live game", () => {
  it("waiting → active game → navigates", () => {
    expect(shouldAutoEnterGame(null, new Set())).toBe(false);
    expect(shouldAutoEnterGame("g1", new Set())).toBe(true);
  });
  it("reopening with an already-active game (fresh tab) navigates", () => {
    expect(shouldAutoEnterGame("g1", new Set())).toBe(true);
  });
  it("finished game → waiting: no id, no navigation", () => {
    expect(shouldAutoEnterGame(null, new Set(["g1"]))).toBe(false);
  });
  it("second Arena game navigates", () => {
    expect(shouldAutoEnterGame("g2", new Set(["g1"]))).toBe(true);
  });
  it("no active game stays on waiting screen", () => {
    expect(shouldAutoEnterGame(undefined, new Set())).toBe(false);
    expect(shouldAutoEnterGame("", new Set())).toBe(false);
  });
  it("same / stale game is never re-entered (no loop)", () => {
    expect(shouldAutoEnterGame("g1", new Set(["g1"]))).toBe(false);
  });
  it("only a server-discovered id for the authenticated player drives navigation", () => {
    expect(lobby).toContain("shouldAutoEnterGame(currentGameId");
    expect(lobby).toContain('navigate({ to: "/tournaments/$slug/game", params: { slug } })');
    expect(lobby).not.toMatch(/gameId.*search|search.*gameId/);
    expect(gameFns).toContain("requireSupabaseAuth");
  });
  it("no manual game buttons remain", () => {
    expect(lobby).not.toContain("Go to your game");
    expect(play).not.toContain("Go to my game");
    expect(panel).not.toMatch(/Go to next game/i);
  });
});
