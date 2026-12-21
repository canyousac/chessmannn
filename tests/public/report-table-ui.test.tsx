// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ReportTableView } from "@/components/reports/ReportTableView";
import { ResultsStandingsTable } from "@/components/public/ResultsStandingsTable";
import type { ReportTable } from "@/lib/reports/tournament-reports";
import { buildStandingsReport } from "@/lib/reports/tournament-reports";
import { rawFixture, snapshotFixture } from "./fixtures";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const standings: ReportTable = {
  id: "standings",
  title: "Standings",
  subtitle: "Open",
  columns: [
    { key: "rank", label: "Rank", align: "center", numeric: true },
    { key: "name", label: "Player" },
    { key: "score", label: "Score", align: "right", numeric: true },
    { key: "buchholz", label: "BH", fullLabel: "Buchholz", align: "center", numeric: true },
  ],
  rows: [
    [
      1,
      { primary: "A Player With a Long Name", secondary: "P-101", playerId: "player-1" },
      "2.5",
      "8",
    ],
  ],
  footnotes: [],
};

const pairings: ReportTable = {
  id: "pairings",
  title: "Pairings",
  subtitle: "Round 1",
  columns: [
    { key: "board", label: "Board", numeric: true },
    { key: "white", label: "White" },
    { key: "black", label: "Black" },
  ],
  rows: [[1, "Player One", "Player Two"]],
  footnotes: [],
};

describe("public standings table presentation", () => {
  it("pins a player above the official standings, survives remount, and unpins without changing rank", () => {
    const snapshot = snapshotFixture();
    const { container, unmount } = render(<ResultsStandingsTable snapshot={snapshot} />);
    const originalRows = Array.from(
      container.querySelectorAll("tbody tr"),
      (row) => row.textContent,
    );
    const lastPlayer = snapshot.standings.rows.at(-1);
    expect(lastPlayer).toBeDefined();
    const name = lastPlayer?.name ?? "";
    expect(originalRows[0]).not.toContain(name);
    fireEvent.click(screen.getByRole("button", { name: `${name}: view all matches` }));
    fireEvent.click(screen.getByRole("button", { name: `Pin ${name} to top` }));
    expect(
      screen.getByRole("button", { name: `Unpin ${name} from top` }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(container.querySelector("tbody tr")?.textContent).toContain(name);
    expect(container.querySelector("tbody tr td")?.textContent).toBe(String(lastPlayer?.rank));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    unmount();

    const restored = render(<ResultsStandingsTable snapshot={snapshot} />);
    expect(restored.container.querySelector("tbody tr")?.textContent).toContain(name);
    fireEvent.click(screen.getByRole("button", { name: `${name}: view all matches` }));
    fireEvent.click(screen.getByRole("button", { name: `Unpin ${name} from top` }));
    expect(
      Array.from(restored.container.querySelectorAll("tbody tr"), (row) => row.textContent),
    ).toEqual(originalRows);
    expect(buildStandingsReport(snapshot, snapshot.standings).rows[0]?.[0]).toBe(
      snapshot.standings.rows[0]?.rank,
    );
  });

  it("searches player names without changing rank or published round details", () => {
    const raw = rawFixture();
    raw.rounds[0].pairings[0].results = [{ result_code: "1-0", white_score: 1 }];
    const snapshot = snapshotFixture(raw);
    const { container } = render(<ResultsStandingsTable snapshot={snapshot} />);
    expect(screen.queryByRole("heading", { name: "Standings" })).toBeNull();
    expect(container.querySelectorAll("tbody tr").length).toBeGreaterThan(1);

    fireEvent.change(screen.getByRole("searchbox", { name: "Search player" }), {
      target: { value: " ALIce " },
    });
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(container.querySelector("tbody tr")?.textContent).toContain("Alice");
    fireEvent.click(screen.getByRole("button", { name: /Round 1: Alice versus Dave/ }));
    expect(screen.getByRole("dialog").textContent).toContain("Dave");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search player" }), {
      target: { value: "missing person" },
    });
    expect(screen.getByText("No players found.")).toBeTruthy();
  });

  it("opens the two players and result when a published round point is selected", () => {
    const raw = rawFixture();
    raw.rounds[0].pairings[0].results = [{ result_code: "1-0", white_score: 1 }];
    const snapshot = snapshotFixture(raw);
    const { container } = render(
      <ReportTableView
        table={buildStandingsReport(snapshot, snapshot.standings)}
        rounds={snapshot.rounds}
      />,
    );
    const resultButton = screen.getByRole("button", {
      name: /Round 1: Alice versus Dave, 1W/,
    });
    expect(resultButton.closest("td")?.className).toContain("text-success");
    fireEvent.click(resultButton);
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Round 1");
    expect(dialog.textContent).toContain("Alice");
    expect(dialog.textContent).toContain("Dave");
    expect(dialog.textContent).toContain("1 – 0");
    expect(dialog.textContent).toContain("White wins");
    expect(dialog.textContent).toContain("White");
    expect(dialog.textContent).toContain("Black");
    const whiteLabel = screen.getByText("White");
    const blackLabel = screen.getByText("Black");
    const whiteColorCard = whiteLabel.previousElementSibling;
    const blackColorCard = blackLabel.previousElementSibling;
    expect(whiteColorCard?.className).toContain("bg-board-piece-light");
    expect(whiteColorCard?.lastElementChild?.className).toContain("bg-board-piece-light");
    expect(blackColorCard?.className).toContain("bg-board-piece-dark");
    expect(blackColorCard?.lastElementChild?.className).toContain("bg-board-piece-dark");
    expect(container.querySelectorAll("tbody button").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Round 2: Alice/ })).toBeNull();
  });

  it("shows a board for an unfinished live game and leaves future rounds empty", () => {
    const raw = rawFixture();
    raw.rounds[1].status = "in_progress";
    const snapshot = snapshotFixture(raw);
    const { container } = render(
      <ReportTableView
        table={buildStandingsReport(snapshot, snapshot.standings)}
        rounds={snapshot.rounds}
      />,
    );

    expect(
      screen.getAllByRole("button", { name: /Round 2: Alice versus Bob, Jr, game in progress/ }),
    ).toHaveLength(2);
    expect(container.querySelectorAll("thead th")).toHaveLength(7);
    const aliceRow = screen.getByRole("button", { name: "Alice: view all matches" }).closest("tr");
    expect(aliceRow?.querySelectorAll("td")[6]?.textContent).toBe("");
  });

  it("lists all of a player's published matches when the player is selected", () => {
    const raw = rawFixture();
    raw.rounds[0].pairings[0].results = [{ result_code: "1-0", white_score: 1 }];
    const snapshot = snapshotFixture(raw);
    render(
      <ReportTableView
        table={buildStandingsReport(snapshot, snapshot.standings)}
        rounds={snapshot.rounds}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Alice: view all matches" }));
    const list = screen.getByRole("dialog");
    const header = screen.getByRole("heading", { name: "Alice" }).parentElement;
    expect(header?.className).toContain("px-5");
    expect(header?.className).toContain("py-4");
    expect(header?.className).toContain("pr-12");
    expect(list.textContent).toContain("Alice");
    expect(list.textContent).toContain("vs Dave");
    expect(list.textContent).toContain("White wins");
    fireEvent.click(screen.getByRole("button", { name: /Round 1: Alice versus Dave/ }));
    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs.some((d) => d.textContent?.includes("Board"))).toBe(true);
  });

  it("places chess.com-style medals at the right edge of the player column for the top three once finished", () => {
    const raw = rawFixture();
    raw.tournament = { ...raw.tournament, status: "finished" };
    const finished = snapshotFixture(raw);
    const { container } = render(
      <ReportTableView
        table={buildStandingsReport(finished, finished.standings)}
        rounds={finished.rounds}
      />,
    );
    const medals = container.querySelectorAll<HTMLImageElement>("img.report-medal");
    expect(medals).toHaveLength(3);
    // Gold / silver / bronze in rank order, at the right edge of the player column.
    expect(String(medals[0]?.getAttribute("src"))).toContain("gold");
    expect(String(medals[1]?.getAttribute("src"))).toContain("silver");
    expect(String(medals[2]?.getAttribute("src"))).toContain("bronze");
    for (const medal of medals) {
      // Medal is pushed to the right edge of the player column, after the name.
      const nameText = medal.parentElement?.querySelector("[data-report-player-name]");
      expect(nameText?.textContent).toBeTruthy();
      expect(medal.classList.contains("ml-auto")).toBe(true);
      expect(
        medal.compareDocumentPosition(nameText ?? medal) & Node.DOCUMENT_POSITION_PRECEDING,
      ).toBeTruthy();
    }

    const running = snapshotFixture(rawFixture());
    const { container: runningContainer } = render(
      <ReportTableView
        table={buildStandingsReport(running, running.standings)}
        rounds={running.rounds}
      />,
    );
    expect(runningContainer.querySelectorAll("img.report-medal")).toHaveLength(0);
  });

  it("left-aligns the player column, centers the rest and removes column resizing", () => {
    const { container } = render(<ReportTableView table={standings} />);
    const headerCells = container.querySelectorAll("thead th");
    const bodyCells = container.querySelectorAll("tbody td");

    // No drag handle is offered on any column edge.
    expect(container.querySelectorAll('[role="separator"]')).toHaveLength(0);
    const columnCount = headerCells.length;
    headerCells.forEach((cell, i) =>
      expect(cell.className).toContain(i === 1 ? "text-left" : "text-center"),
    );
    bodyCells.forEach((cell, i) => {
      const isPlayer = i % columnCount === 1;
      expect(cell.className).toContain(isPlayer ? "text-left" : "text-center");
      expect(cell.className).not.toContain(isPlayer ? "text-center" : "text-left");
      expect(cell.className).not.toContain("border-r");
    });
    // Widths stay fixed so the centered columns keep their shape.
    expect(container.querySelector("colgroup col")?.getAttribute("style")).toContain("width: 56px");
  });

  it("keeps only the rank column sticky while player and score scroll", () => {
    const { container } = render(<ReportTableView table={standings} />);
    const headerCells = container.querySelectorAll("thead th");
    const bodyCells = container.querySelectorAll("tbody td");

    expect(container.querySelector("[data-standings-scroller='true']")).not.toBeNull();
    expect(headerCells[0]?.className).toContain("sticky");
    expect(headerCells[0]?.className).toContain("left-0");
    expect(headerCells[1]?.className).not.toContain("sticky");
    expect(headerCells[1]?.className).not.toContain("left-");
    expect(headerCells[2]?.className).not.toContain("sticky");
    expect(bodyCells[0]?.className).toContain("sticky");
    expect(bodyCells[0]?.className).toContain("left-0");
    expect(bodyCells[1]?.className).not.toContain("sticky");
    expect(bodyCells[1]?.className).not.toContain("left-");
    expect(bodyCells[1]?.getAttribute("style")).toBeNull();
    expect(bodyCells[2]?.className).not.toContain("sticky");
  });
});

describe("other public report tables", () => {
  it("offers no resize affordance in public mode and keeps other reports aligned as authored", () => {
    const { container } = render(<ReportTableView table={pairings} publicTable />);

    expect(container.querySelectorAll('[role="separator"]')).toHaveLength(0);
    container.querySelectorAll("thead th").forEach((cell) => {
      expect(cell.className).toContain("text-left");
      expect(cell.className).not.toContain("text-center");
    });
    container.querySelectorAll("tbody td").forEach((cell) => {
      expect(cell.className).not.toContain("text-center");
      expect(cell.className).not.toContain("border-r");
    });
  });
});
