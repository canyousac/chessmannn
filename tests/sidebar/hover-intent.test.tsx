// @vitest-environment jsdom
// The collapsed sidebar rail opens on hover with intent: a dwell delay before
// opening, and a grace period before closing.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SIDEBAR_HOVER_CLOSE_DELAY_MS,
  SIDEBAR_HOVER_OPEN_DELAY_MS,
  useSidebarHoverIntent,
} from "@/hooks/useSidebarHoverIntent";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Harness({ collapsed }: { collapsed: boolean }) {
  const { hoverOpen, onHoverEnter, onHoverLeave, closeHoverPeek } =
    useSidebarHoverIntent(collapsed);
  return (
    <div
      data-testid="rail"
      onMouseEnter={onHoverEnter}
      onMouseLeave={onHoverLeave}
      data-open={String(hoverOpen)}
    >
      <button type="button" onClick={closeHoverPeek}>
        Close sidebar
      </button>
    </div>
  );
}

describe("sidebar hover intent", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("does not open before the dwell delay elapses", () => {
    const view = render(<Harness collapsed />);
    const rail = view.getByTestId("rail");
    fireEvent.mouseEnter(rail);
    act(() => {
      vi.advanceTimersByTime(SIDEBAR_HOVER_OPEN_DELAY_MS - 50);
    });
    expect(rail.getAttribute("data-open")).toBe("false");
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(rail.getAttribute("data-open")).toBe("true");
  });

  it("opens after the dwell delay when the pointer stays", () => {
    const view = render(<Harness collapsed />);
    const rail = view.getByTestId("rail");
    fireEvent.mouseEnter(rail);
    act(() => {
      vi.advanceTimersByTime(SIDEBAR_HOVER_OPEN_DELAY_MS);
    });
    expect(rail.getAttribute("data-open")).toBe("true");
  });

  it("stays open through the grace period after the pointer leaves, then closes", () => {
    const view = render(<Harness collapsed />);
    const rail = view.getByTestId("rail");
    fireEvent.mouseEnter(rail);
    act(() => {
      vi.advanceTimersByTime(SIDEBAR_HOVER_OPEN_DELAY_MS);
    });
    fireEvent.mouseLeave(rail);
    act(() => {
      vi.advanceTimersByTime(SIDEBAR_HOVER_CLOSE_DELAY_MS - 50);
    });
    expect(rail.getAttribute("data-open")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(rail.getAttribute("data-open")).toBe("false");
  });

  it("re-entering during the grace period cancels the close", () => {
    const view = render(<Harness collapsed />);
    const rail = view.getByTestId("rail");
    fireEvent.mouseEnter(rail);
    act(() => {
      vi.advanceTimersByTime(SIDEBAR_HOVER_OPEN_DELAY_MS);
    });
    fireEvent.mouseLeave(rail);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.mouseEnter(rail);
    act(() => {
      vi.advanceTimersByTime(SIDEBAR_HOVER_CLOSE_DELAY_MS + SIDEBAR_HOVER_OPEN_DELAY_MS);
    });
    expect(rail.getAttribute("data-open")).toBe("true");
  });

  it("closes the hover preview immediately from its collapse control", () => {
    const view = render(<Harness collapsed />);
    const rail = view.getByTestId("rail");
    fireEvent.mouseEnter(rail);
    act(() => {
      vi.advanceTimersByTime(SIDEBAR_HOVER_OPEN_DELAY_MS);
    });
    expect(rail.getAttribute("data-open")).toBe("true");
    fireEvent.click(view.getByRole("button", { name: "Close sidebar" }));
    expect(rail.getAttribute("data-open")).toBe("false");
  });

  it("an expanded sidebar never opens the hover peek", () => {
    const view = render(<Harness collapsed={false} />);
    const rail = view.getByTestId("rail");
    fireEvent.mouseEnter(rail);
    act(() => {
      vi.advanceTimersByTime(SIDEBAR_HOVER_OPEN_DELAY_MS * 2);
    });
    expect(rail.getAttribute("data-open")).toBe("false");
  });
});
