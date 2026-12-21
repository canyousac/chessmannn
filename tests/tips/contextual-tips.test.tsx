// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ContextualTips } from "@/components/tips/ContextualTips";
import { isTipsDismissed, tipsFor } from "@/lib/tips/tips";

Object.defineProperty(window, "matchMedia", {
  configurable: true,
  value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("contextual tips", () => {
  it("hides admin tips from arbiters", () => {
    expect(tipsFor("tournaments", { canManage: false })).toHaveLength(0);
    expect(tipsFor("tournaments", { canManage: true })[0]?.title).toBe("Create an event");
  });

  it("renders the reference card without a primary action and navigates both tips", () => {
    const openEventForm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ContextualTips
        screen="tournaments"
        context={{ canManage: true }}
        actions={{ "open-event-form": openEventForm }}
        open
        onOpenChange={onOpenChange}
      />,
    );
    expect(screen.getByText("Tip")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Tip" }).className).toContain(
      "bottom-[calc(3.5rem+env(safe-area-inset-bottom)+12px)]",
    );
    expect(screen.getByRole("complementary", { name: "Tip" }).className).toContain(
      "md:bottom-[max(20px,env(safe-area-inset-bottom))]",
    );
    expect(screen.getByRole("heading", { name: "Create an event" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("img", { name: /creating an event/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try it now" })).toBeNull();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next tip" }));
    expect(screen.getByRole("heading", { name: "Create a tournament" })).toBeTruthy();
    expect(screen.getByRole("img", { name: /creating a tournament/i })).toBeTruthy();
    expect(screen.getByText("2 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Previous tip" }));
    expect(screen.getByRole("heading", { name: "Create an event" })).toBeTruthy();
    expect(openEventForm).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(isTipsDismissed("tournaments")).toBe(false);
  });

  it("keeps playback paused when moving to the next tip", () => {
    render(
      <ContextualTips
        screen="tournaments"
        context={{ canManage: true }}
        open
        onOpenChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play demonstration" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause demonstration" }));
    fireEvent.click(screen.getByRole("button", { name: "Next tip" }));
    expect(screen.getByRole("button", { name: "Play demonstration" })).toBeTruthy();
    expect(
      screen.getByRole("img", { name: /creating a tournament/i }).getAttribute("data-frame"),
    ).toBe("0");
  });

  it("closes without running actions", () => {
    const openEventForm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ContextualTips
        screen="tournaments"
        context={{ canManage: true }}
        actions={{ "open-event-form": openEventForm }}
        open
        onOpenChange={onOpenChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close tip" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(openEventForm).not.toHaveBeenCalled();
    expect(isTipsDismissed("tournaments")).toBe(true);
  });
});
