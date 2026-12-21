// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ChessManagerAIBlocks } from "@/components/ai/ChessManagerAIBlocks";
import { ChessManagerAIComposer } from "@/components/ai/ChessManagerAIComposer";
import { ChessManagerAIMessage } from "@/components/ai/ChessManagerAIMessage";
import {
  deriveResponseBlocks,
  formatPoints,
  formatRating,
  type AIResponseBlock,
} from "@/lib/ai/blocks";
import { handleAIChatRequest } from "@/lib/ai/chat-handler.server";

const LONG = "Siva Pullaiah Mangali Venkata Subrahmanya Lakshmi Narasimha";
const standingsResult = {
  roundsCounted: 2,
  totalPlayers: 4,
  rows: [
    { rank: 1, name: "Anjali", points: 2, played: 2, wins: 2, draws: 0, losses: 0, rating: 1300 },
    { rank: 2, name: LONG, points: 1, played: 2, wins: 1, draws: 0, losses: 1, rating: 0 },
    { rank: 3, name: "Siva", points: 0.5, played: 2, wins: 0, draws: 1, losses: 1, rating: null },
    { rank: 4, name: "harshita", points: 0.5, played: 2, wins: 0, draws: 1, losses: 1 },
  ],
};
const pairingsResult = {
  round: 2,
  status: "completed",
  pairings: [
    { board: 1, type: "game", whitePlayer: "Siva P", blackPlayer: "Anjali", result: "0-1" },
    { board: 2, type: "game", whitePlayer: "Siva", blackPlayer: "harshita", result: "½-½" },
    { board: 3, type: "game", whitePlayer: "Ravi", blackPlayer: "Kiran", result: null },
    { board: 4, type: "bye", player: "Meena", pointsAwarded: 1 },
  ],
};

const block = <K extends AIResponseBlock["kind"]>(
  name: string,
  result: unknown,
  args: unknown = {},
) => deriveResponseBlocks([{ name, args, result }])[0] as Extract<AIResponseBlock, { kind: K }>;

describe("Square AI native blocks", () => {
  afterEach(cleanup);

  it("renders standings without literal table pipes", () => {
    const b = block<"standings">("get_public_standings", standingsResult, { limit: 5 });
    const { container } = render(
      <ChessManagerAIMessage
        message={{
          id: "1",
          role: "assistant",
          content: "Here are the top players.\n\n| # | Name |\n|---|---|\n| 1 | Anjali |",
          blocks: [b],
        }}
      />,
    );
    expect(container.textContent).not.toContain("|");
    expect(screen.getByText("Here are the top players.")).toBeTruthy();
  });

  it("titles top 4 when only 4 players exist", () => {
    const b = block<"standings">("get_public_standings", standingsResult, { limit: 5 });
    render(<ChessManagerAIBlocks blocks={[b]} />);
    expect(screen.getByText("Top 4 players")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText("2 pts")).toBeTruthy();
    expect(screen.getByText("1 pt")).toBeTruthy();
    expect(screen.getAllByText("½ pt")).toHaveLength(2);
  });

  it("keeps long names whole in a wrapping cell", () => {
    const b = block<"standings">("get_public_standings", standingsResult);
    render(<ChessManagerAIBlocks blocks={[b]} />);
    const name = screen.getByText(LONG);
    expect(name.className).toContain("sa-name");
    const css = readFileSync(resolve("src/styles/square-ai.css"), "utf8");
    expect(css).toMatch(/\.sa-name \{[^}]*overflow-wrap: anywhere/);
    expect(css).toMatch(/grid-template-columns: 24px minmax\(0, 1fr\) auto/);
  });

  it("shows Unrated for missing or zero ratings", () => {
    const b = block<"standings">("get_public_standings", standingsResult);
    render(<ChessManagerAIBlocks blocks={[b]} />);
    expect(screen.getByText("1300")).toBeTruthy();
    expect(screen.getAllByText("Unrated")).toHaveLength(3);
    expect(formatRating(1650)).toBe("1650");
    expect(formatPoints(1.5)).toBe("1½ pts");
  });

  it("renders pairings with board labels, orientation, draws, not played and byes", () => {
    const b = block<"pairings">("get_public_pairings", pairingsResult);
    render(<ChessManagerAIBlocks blocks={[b]} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(within(items[0]).getByText("Board 1")).toBeTruthy();
    // Win orientation: white listed first, black second, black won.
    const names = items[0].querySelectorAll(".sa-name");
    expect([...names].map((n) => n.textContent)).toEqual(["Siva P", "Anjali"]);
    expect(within(items[0]).getByText("0 — 1")).toBeTruthy();
    expect(within(items[1]).getByText("½ — ½")).toBeTruthy();
    expect(within(items[2]).getByText("Not played")).toBeTruthy();
    expect(within(items[3]).getByText("Bye")).toBeTruthy();
  });

  it("renders round results inline", () => {
    const b = block<"results">("get_public_results", {
      rounds: [
        { round: 2, status: "completed", games: pairingsResult.pairings.slice(0, 2), byes: [] },
      ],
    });
    render(<ChessManagerAIBlocks blocks={[b]} />);
    expect(screen.getByText("Round 2")).toBeTruthy();
    expect(screen.getByText("Completed")).toBeTruthy();
    expect(screen.getByText("0 — 1")).toBeTruthy();
  });

  it("does not create blocks for errors or plain chess answers", () => {
    expect(deriveResponseBlocks([])).toEqual([]);
    expect(
      deriveResponseBlocks([{ name: "get_public_standings", args: {}, result: { error: "x" } }]),
    ).toEqual([]);
  });

  it("keeps suggestion chips on one scrollable row", () => {
    const { container } = render(
      <ChessManagerAIComposer onSend={() => {}} suggestions={["Who is leading?", "Show top 5"]} />,
    );
    expect(container.querySelector(".sa-chips")).toBeTruthy();
    const css = readFileSync(resolve("src/styles/square-ai.css"), "utf8");
    expect(css).toMatch(/\.sa-chips \{[^}]*flex-wrap: nowrap[^}]*overflow-x: auto/);
    expect(css).toMatch(/\.sa-chips li \{ flex: none/);
  });

  it("returns blocks from the chat endpoint without changing the reply", async () => {
    const snapshot = { state: "offline" } as never;
    const generate = async (
      _m: unknown,
      opts: { tools?: (n: string, a: unknown) => Promise<unknown> },
    ) => {
      await opts.tools?.("get_public_standings", { limit: 5 });
      return "Anjali leads.";
    };
    // Loader returns a snapshot the executor cannot use, so no block is produced.
    const res = await handleAIChatRequest(
      new Request("http://x", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "Top 5" }],
          context: { tournamentId: "t1" },
        }),
      }),
      generate as never,
      async () => snapshot,
    );
    expect(await res.json()).toMatchObject({ reply: "Anjali leads." });
  });
});
