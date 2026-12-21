import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  INITIAL_SUGGESTIONS,
  MAX_SUGGESTIONS,
  getContextualSuggestions,
  isSameQuestion,
} from "@/components/ai/suggestions";
import type { ChessManagerAIMessage } from "@/components/ai/types";
import type { AIResponseBlock } from "@/lib/ai/blocks";

let n = 0;
const user = (content: string): ChessManagerAIMessage => ({ id: `u${++n}`, role: "user", content });
const bot = (blocks: AIResponseBlock[] = [], content = "ok"): ChessManagerAIMessage => ({
  id: `a${++n}`,
  role: "assistant",
  content,
  blocks,
});

const row = (rank: number, name: string, points: number, losses: number) => ({
  rank,
  name,
  points,
  played: 2,
  wins: 2 - losses,
  draws: 0,
  losses,
});
const standings = (
  rows = [
    row(1, "Anjali", 2, 0),
    row(2, "Ravi", 1, 1),
    row(3, "Kiran", 1, 1),
    row(4, "Siva", 0, 2),
    row(5, "Meena", 0, 2),
  ],
  more = 3,
): AIResponseBlock => ({
  kind: "standings",
  title: `Top ${rows.length} players`,
  rows,
  showRating: false,
  more,
});
const roundsBlock = (rounds: { round: number; status: string }[]): AIResponseBlock => ({
  kind: "rounds",
  totalRounds: 5,
  rounds,
});
const pairings = (round: number, status: string, withBye = false): AIResponseBlock => ({
  kind: "pairings",
  round,
  status,
  games: [
    {
      type: "game",
      board: 1,
      white: "Anjali",
      black: "Ravi",
      result: status === "completed" ? "1-0" : null,
    },
    ...(withBye ? [{ type: "bye" as const, board: null, player: "Meena" }] : []),
  ],
});
const get = (msgs: ChessManagerAIMessage[]) =>
  getContextualSuggestions({ conversationHistory: msgs });

describe("Square AI contextual suggestions", () => {
  it("1. shows initial suggestions on open", () => {
    expect(get([])).toEqual(INITIAL_SUGGESTIONS);
  });

  it("2. drops 'Show top 5' after the user asked for the top 5", () => {
    const s = get([user("Show me the top 5 players."), bot([standings()])]);
    expect(s).not.toContain("Show top 5");
  });

  it("3+4. standings produce follow-ups using the actual leader", () => {
    const s = get([user("Show me the top 5 players."), bot([standings()])]);
    expect(s).toEqual([
      "Who is undefeated?",
      "Who does Anjali play next?",
      "Show Anjali's results",
    ]);
  });

  it("5. specific player context gives player suggestions", () => {
    const s = get([
      user("Show me the top 5 players."),
      bot([standings()]),
      user("How is Ravi doing?"),
      bot(),
    ]);
    expect(s).toEqual([
      "Show Ravi's results",
      "How many points does Ravi have?",
      "Who does Ravi play next?",
    ]);
  });

  it("6. round context suggests the next existing round", () => {
    const blocks = [
      roundsBlock([
        { round: 1, status: "completed" },
        { round: 2, status: "completed" },
        { round: 3, status: "paired (published, not started)" },
      ]),
    ];
    const s = get([user("What happened in round 2?"), bot(blocks)]);
    expect(s[0]).toBe("Who is leading now?");
    expect(s).toContain("Show round 3 pairings");
  });

  it("7. pairing context suggests bye only when a bye exists", () => {
    expect(get([user("Show the pairings"), bot([pairings(2, "in progress", true)])])).toContain(
      "Who has a bye?",
    );
    expect(get([user("Show the pairings"), bot([pairings(2, "in progress")])])).not.toContain(
      "Who has a bye?",
    );
  });

  it("8. results context offers next round only when one exists", () => {
    const pending = get([
      user("Show the results"),
      bot([
        roundsBlock([
          { round: 1, status: "completed" },
          { round: 2, status: "in progress" },
        ]),
      ]),
    ]);
    expect(pending.slice(0, 3)).toEqual([
      "Show current standings",
      "Who is undefeated?",
      "What happens in the next round?",
    ]);
    const done = get([
      user("Show the results"),
      bot([roundsBlock([{ round: 1, status: "completed" }])]),
    ]);
    expect(done).not.toContain("What happens in the next round?");
  });

  it("9. general chess questions get chess follow-ups", () => {
    expect(get([user("What is a fork?"), bot()])).toEqual([
      "Show me an example",
      "Explain it simply",
      "What is a pin?",
    ]);
  });

  it("10. never duplicates, nor repeats the latest question", () => {
    const s = get([user("Who is leading?"), bot([standings()])]);
    expect(new Set(s).size).toBe(s.length);
    expect(s).not.toContain("Who is leading?");
    expect(isSameQuestion("Show top 5", "Show me the top 5 players.")).toBe(true);
    expect(isSameQuestion("Who is leading now?", "who's leading")).toBe(true);
    expect(isSameQuestion("Show the results", "Show Anjali's results")).toBe(false);
  });

  it("11. does not reference unavailable rounds", () => {
    const s = get([
      user("What happened in round 2?"),
      bot([
        roundsBlock([
          { round: 1, status: "completed" },
          { round: 2, status: "completed" },
        ]),
      ]),
    ]);
    expect(s.join(" ")).not.toMatch(/round 3/i);
  });

  it("12. does not reference nonexistent players", () => {
    const s = get([user("Who does Zorro play next?"), bot([standings()])]);
    expect(s.join(" ")).not.toMatch(/Zorro/);
  });

  it("13. does not suggest an unavailable next opponent", () => {
    const blocks = [
      standings(),
      roundsBlock([
        { round: 1, status: "completed" },
        { round: 2, status: "completed" },
      ]),
    ];
    const s = get([user("How is Anjali doing?"), bot(blocks)]);
    expect(s).toEqual([
      "Show Anjali's results",
      "How many points does Anjali have?",
      "Who is leading?",
    ]);
  });

  it("14. tournament switch clears old context", () => {
    expect(get([])).toEqual(INITIAL_SUGGESTIONS);
    const src = readFileSync(
      resolve(__dirname, "../../src/components/ai/ChessManagerAIChat.tsx"),
      "utf8",
    );
    expect(src).toMatch(/tournament:\$\{context\.tournamentId\}/);
    expect(src).toMatch(/\[scopeKey\]/);
    const route = readFileSync(resolve(__dirname, "../../src/routes/t.$slug.index.tsx"), "utf8");
    expect(route).toMatch(/<ChessManagerAIChat\s+key=\{t\.id\}/);
  });

  it("15. returns at most 3 suggestions", () => {
    for (const q of [
      "Who is leading?",
      "Show pairings",
      "Show results",
      "Round 1?",
      "Hi",
      "What is castling?",
    ]) {
      expect(
        get([user(q), bot([standings(), pairings(1, "in progress", true)])]).length,
      ).toBeLessThanOrEqual(MAX_SUGGESTIONS);
    }
  });

  it("omits 'Who is undefeated?' when a complete table shows nobody undefeated", () => {
    const rows = [row(1, "A", 1, 1), row(2, "B", 1, 1)];
    expect(get([user("Show standings"), bot([standings(rows, 0)])])).not.toContain(
      "Who is undefeated?",
    );
  });

  it("makes no network request", () => {
    const src = readFileSync(resolve(__dirname, "../../src/components/ai/suggestions.ts"), "utf8");
    expect(src).not.toMatch(/fetch\(|apiResponder|supabase/);
  });
});
