// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole, getAllByRole } from "@testing-library/dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChessBoardView } from "@/components/online/ChessBoardView";
import { LiveClock, formatClock } from "@/components/online/LiveClock";
import type { LiveGameView } from "@/lib/online/board";

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function render(node: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(node));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

describe("Phase 7 — rendered board and clock", () => {
  it("submits a selected legal move and exposes its state without color alone", () => {
    const onMove = vi.fn();
    const screen = render(
      <ChessBoardView
        moves=""
        initialFen="startpos"
        orientation="white"
        interactive
        onMove={onMove}
      />,
    );
    act(() => fireEvent.click(getByRole(screen, "gridcell", { name: /e2, White pawn/i })));
    expect(getByRole(screen, "gridcell", { name: /e2, White pawn, selected/i })).toBeTruthy();
    const target = getByRole(screen, "gridcell", { name: /e4, Empty, legal destination/i });
    act(() => fireEvent.click(target));
    expect(onMove).toHaveBeenCalledWith("e2e4");
  });

  it("disables all squares when the streamed game is not interactive", () => {
    const screen = render(
      <ChessBoardView
        moves=""
        initialFen="startpos"
        orientation="black"
        interactive={false}
        onMove={vi.fn()}
      />,
    );
    expect(getAllByRole(screen, "gridcell")).toHaveLength(64);
    expect(getAllByRole(screen, "gridcell").every((cell) => cell.hasAttribute("disabled"))).toBe(
      true,
    );
  });

  it("formats authoritative clock values and announces low time", () => {
    expect(formatClock(610_000)).toBe("10:10");
    expect(formatClock(9_950)).toBe("0:09.9");
    const view: LiveGameView = {
      firstMoveDeadlineAt: null,
      gameId: "abcd1234",
      moves: "e2e4 e7e5",
      clockAt: Date.now(),
      initialFen: "startpos",
      status: "started",
      winner: null,
      turn: "white",
      finished: false,
      clock: {
        whiteMs: 9_950,
        blackMs: 60_000,
        whiteIncrementMs: 0,
        blackIncrementMs: 0,
      },
      white: { name: "Alice", rating: 1600 },
      black: { name: "Bob", rating: 1580 },
      mySide: "white",
      whiteDrawOffer: false,
      blackDrawOffer: false,
      speed: "rapid",
    };
    const screen = render(<LiveClock view={view} side="white" />);
    expect(getByLabelText(screen, "white clock").textContent).toContain("low time");
  });
});
