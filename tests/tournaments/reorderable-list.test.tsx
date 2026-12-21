// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReorderableList } from "@/components/tournaments/ReorderableList";

const ITEMS = ["a", "b", "c"];

function setup(onReorder = vi.fn(), onOpen = vi.fn()) {
  const view = render(
    <ReorderableList
      items={ITEMS}
      getKey={(item) => item}
      groupOf={() => "all"}
      onReorder={onReorder}
      renderItem={(item, dragActive) => (
        <div data-testid={`card-${item}`} onClick={() => onOpen(item)}>
          {item}
          {dragActive ? " collapsed" : ""}
        </div>
      )}
    />,
  );
  const row = (key: string) => {
    const element = screen.getByTestId(`card-${key}`).closest("li");
    if (!element) throw new Error("Missing row");
    return element;
  };
  return { ...view, row, onReorder, onOpen };
}

function touchDown(el: HTMLElement) {
  fireEvent.touchStart(el, { touches: [{ clientX: 10, clientY: 10 }] });
}

beforeEach(() => {
  vi.spyOn(window, "scrollBy").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("ReorderableList touch hold-to-drag", () => {
  it("transfers a starred card in both directions without committing a manual reorder", () => {
    const onReorder = vi.fn();
    const list = (pinned: string[]) => (
      <ReorderableList
        items={ITEMS}
        getKey={(item) => item}
        groupOf={() => "all"}
        isPinned={(item) => pinned.includes(item)}
        onReorder={onReorder}
        renderItem={(item) => <div data-testid={`card-${item}`}>{item}</div>}
      />
    );
    const view = render(list(["a"]));
    view.rerender(list(["a", "c"]));
    expect(screen.getByRole("region", { name: "Favourite tournaments" }).textContent).toContain(
      "c",
    );
    expect(screen.getByRole("region", { name: "All tournaments" }).textContent).not.toContain("c");
    view.rerender(list(["a"]));
    expect(screen.getByRole("region", { name: "All tournaments" }).textContent).toContain("c");
    expect(screen.getAllByTestId("card-c")).toHaveLength(1);
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("holding a card activates the drag and marks every row collapsed", () => {
    vi.useFakeTimers();
    const { row } = setup();
    touchDown(row("a"));
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByTestId("card-b").textContent).toContain("collapsed");
    expect(screen.getByTestId("card-c").textContent).toContain("collapsed");
    fireEvent.touchEnd(row("a"), { touches: [] });
    expect(screen.getByTestId("card-b").textContent).toContain("collapsed");
    act(() => vi.advanceTimersByTime(450));
    expect(screen.getByTestId("card-b").textContent).not.toContain("collapsed");
  });

  it("dragging past the next row commits the new order on release", () => {
    vi.useFakeTimers();
    const { row, onReorder } = setup();
    touchDown(row("a"));
    act(() => vi.advanceTimersByTime(500));
    fireEvent.touchMove(row("a"), { touches: [{ clientX: 10, clientY: 100 }] });
    fireEvent.touchEnd(row("a"), { touches: [] });
    expect(onReorder).toHaveBeenCalledWith(["b", "a", "c"]);
  });

  it("a drag never ends as a tap that opens the card", () => {
    vi.useFakeTimers();
    const { row, onOpen } = setup();
    touchDown(row("a"));
    act(() => vi.advanceTimersByTime(500));
    fireEvent.touchEnd(row("a"), { touches: [] });
    fireEvent.click(screen.getByTestId("card-a"));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("a quick tap opens the card without reordering", () => {
    vi.useFakeTimers();
    const { row, onReorder, onOpen } = setup();
    touchDown(row("a"));
    act(() => vi.advanceTimersByTime(100));
    fireEvent.touchEnd(row("a"), { touches: [] });
    fireEvent.click(screen.getByTestId("card-a"));
    expect(onReorder).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledWith("a");
  });

  it("moving before the hold fires keeps it a scroll, not a drag", () => {
    vi.useFakeTimers();
    const { row } = setup();
    touchDown(row("a"));
    fireEvent.touchMove(row("a"), { touches: [{ clientX: 10, clientY: 60 }] });
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByTestId("card-b").textContent).not.toContain("collapsed");
  });

  it("activates at exactly 350ms, not before", () => {
    vi.useFakeTimers();
    const { row } = setup();
    touchDown(row("a"));
    act(() => vi.advanceTimersByTime(349));
    expect(screen.getByTestId("card-b").textContent).not.toContain("collapsed");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("card-b").textContent).toContain("collapsed");
  });

  it("cancels a hold after movement exceeding 8px", () => {
    vi.useFakeTimers();
    const { row } = setup();
    touchDown(row("a"));
    fireEvent.touchMove(row("a"), { touches: [{ clientX: 19, clientY: 10 }] });
    act(() => vi.advanceTimersByTime(350));
    expect(screen.getByTestId("card-b").textContent).not.toContain("collapsed");
  });

  it("keeps event cards collapsed until exactly 450ms after drop", () => {
    vi.useFakeTimers();
    const { row } = setup();
    touchDown(row("a"));
    act(() => vi.advanceTimersByTime(350));
    fireEvent.touchEnd(row("a"), { touches: [] });
    act(() => vi.advanceTimersByTime(449));
    expect(screen.getByTestId("card-b").textContent).toContain("collapsed");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("card-b").textContent).not.toContain("collapsed");
  });

  it("labels the starred group Favourite without a count", () => {
    render(
      <ReorderableList
        items={ITEMS}
        getKey={(item) => item}
        groupOf={() => "all"}
        isPinned={(item) => item === "a"}
        onReorder={vi.fn()}
        renderItem={(item) => <div data-testid={`card-${item}`}>{item}</div>}
      />,
    );
    expect(screen.getByRole("region", { name: "Favourite tournaments" })).toBeTruthy();
    const heading = screen.getByText("Favourite");
    expect(heading.textContent).toBe("Favourite");
    expect(heading.textContent).not.toMatch(/\d/);
  });

  it("reorders pinned cards without crossing groups and saves the complete order", () => {
    const onReorder = vi.fn();
    render(
      <ReorderableList
        items={ITEMS}
        getKey={(item) => item}
        groupOf={() => "all"}
        isPinned={(item) => item !== "c"}
        onReorder={onReorder}
        handleLabel={(item) => `Reorder ${item}`}
        renderItem={(item) => <div data-testid={`card-${item}`}>{item}</div>}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: /Reorder a\./ }), { key: "ArrowDown" });
    expect(onReorder).toHaveBeenCalledWith(["b", "a", "c"]);
    fireEvent.keyDown(screen.getByRole("button", { name: /Reorder a\./ }), { key: "ArrowDown" });
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Reorder c\./ })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: /Reorder c\./ }), { key: "ArrowUp" });
    expect(onReorder).toHaveBeenCalledTimes(1);
  });

  it("reorders non-pinned cards using arrow keys while preserving the pinned group", () => {
    const onReorder = vi.fn();
    render(
      <ReorderableList
        items={ITEMS}
        getKey={(item) => item}
        groupOf={() => "all"}
        isPinned={(item) => item === "a"}
        onReorder={onReorder}
        handleLabel={(item) => `Reorder ${item}`}
        renderItem={(item) => <div>{item}</div>}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: /Reorder b\./ }), { key: "ArrowDown" });
    expect(onReorder).toHaveBeenCalledWith(["a", "c", "b"]);
    fireEvent.keyDown(screen.getByRole("button", { name: /Reorder c\./ }), { key: "ArrowUp" });
    expect(onReorder).toHaveBeenCalledTimes(1);
  });

  it("touch-reorders non-pinned cards after the same 350ms hold", () => {
    vi.useFakeTimers();
    const onReorder = vi.fn();
    render(
      <ReorderableList
        items={ITEMS}
        getKey={(item) => item}
        groupOf={() => "rest"}
        isPinned={() => false}
        onReorder={onReorder}
        renderItem={(item, collapsed) => (
          <div data-testid={`card-${item}`}>{collapsed ? "collapsed" : item}</div>
        )}
      />,
    );
    const row = screen.getByTestId("card-a").closest("li");
    if (!row) throw new Error("Missing row");
    touchDown(row);
    act(() => vi.advanceTimersByTime(349));
    expect(screen.getByTestId("card-b").textContent).toBe("b");
    act(() => vi.advanceTimersByTime(1));
    fireEvent.touchMove(row, { touches: [{ clientX: 10, clientY: 100 }] });
    fireEvent.touchEnd(row, { touches: [] });
    expect(onReorder).toHaveBeenCalledWith(["b", "a", "c"]);
  });

  it("does not arm a hold from pin or menu controls", () => {
    vi.useFakeTimers();
    render(
      <ReorderableList
        items={ITEMS}
        getKey={(item) => item}
        groupOf={() => "all"}
        onReorder={vi.fn()}
        renderItem={(item, collapsed) => (
          <div>
            <button aria-label={`Pin ${item}`}>Pin</button>
            <span data-testid={`card-${item}`}>{collapsed ? "collapsed" : item}</span>
          </div>
        )}
      />,
    );
    touchDown(screen.getByRole("button", { name: "Pin a" }));
    act(() => vi.advanceTimersByTime(350));
    expect(screen.getByTestId("card-b").textContent).toBe("b");
  });

  it("commits a mobile drop only once", () => {
    vi.useFakeTimers();
    const { row, onReorder } = setup();
    touchDown(row("a"));
    act(() => vi.advanceTimersByTime(350));
    fireEvent.touchMove(row("a"), { touches: [{ clientX: 10, clientY: 100 }] });
    fireEvent.touchEnd(row("a"), { touches: [] });
    fireEvent.touchEnd(row("a"), { touches: [] });
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(["b", "a", "c"]);
  });

  it("cancels an interrupted mobile drag without saving", () => {
    vi.useFakeTimers();
    const { row, onReorder } = setup();
    touchDown(row("a"));
    act(() => vi.advanceTimersByTime(350));
    fireEvent.touchMove(row("a"), { touches: [{ clientX: 10, clientY: 100 }] });
    fireEvent.touchCancel(row("a"));
    expect(onReorder).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(450));
    expect(screen.getByTestId("card-b").textContent).toBe("b");
  });
});
