// @vitest-environment jsdom
// Global offline experience: browser-level network detection only. Server,
// Supabase, HTTP and payment-gateway failures must never surface this screen.

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NetworkStatusProvider } from "@/hooks/useNetworkStatus";
import { OfflineBoundary } from "@/components/network/OfflineBoundary";

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { value, configurable: true });
}

function goOffline() {
  setOnline(false);
  act(() => {
    window.dispatchEvent(new Event("offline"));
  });
}

function goOnline() {
  setOnline(true);
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
}

function renderApp(children = <div data-testid="app">Tournaments</div>) {
  return render(
    <NetworkStatusProvider>
      <OfflineBoundary>{children}</OfflineBoundary>
    </NetworkStatusProvider>,
  );
}

afterEach(() => {
  cleanup();
  setOnline(true);
  vi.restoreAllMocks();
});

describe("global offline experience", () => {
  it("renders the application normally while online", () => {
    setOnline(true);
    renderApp();
    expect(screen.getByTestId("app")).toBeTruthy();
    expect(screen.queryByText("No internet connection")).toBeNull();
  });

  it("shows the offline page when the browser goes offline", () => {
    renderApp();
    goOffline();
    expect(screen.getByRole("heading", { name: "No internet connection" })).toBeTruthy();
    expect(
      screen.getByText("You're offline right now. Check your internet connection and try again."),
    ).toBeTruthy();
  });

  it("removes the offline page when the browser comes back online", () => {
    renderApp();
    goOffline();
    expect(screen.queryByText("No internet connection")).not.toBeNull();
    goOnline();
    expect(screen.queryByText("No internet connection")).toBeNull();
  });

  it("stays offline when Try again is pressed while still offline", () => {
    renderApp();
    goOffline();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByText("No internet connection")).not.toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Still no connection");
  });

  it("recovers when Try again is pressed after the connection returns", () => {
    renderApp();
    goOffline();
    setOnline(true); // no online event fired; retry must re-read navigator.onLine
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByText("No internet connection")).toBeNull();
  });

  it("preserves the underlying route/app tree across an offline cycle", () => {
    renderApp(<div data-testid="app">/tournaments/abc</div>);
    const before = screen.getByTestId("app");
    goOffline();
    goOnline();
    expect(screen.getByTestId("app")).toBe(before);
  });

  it("does not trigger for server, HTTP or payment errors while online", () => {
    setOnline(true);
    renderApp(<div data-testid="app">error</div>);
    for (const detail of ["supabase 500", "http 401", "cashfree gateway failure"]) {
      act(() => {
        window.dispatchEvent(new CustomEvent("app-error", { detail }));
      });
    }
    expect(screen.queryByText("No internet connection")).toBeNull();
  });

  it("registers no duplicate listeners across rerenders and cleans up on unmount", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { rerender, unmount } = renderApp();
    rerender(
      <NetworkStatusProvider>
        <OfflineBoundary>
          <div data-testid="app">Tournaments</div>
        </OfflineBoundary>
      </NetworkStatusProvider>,
    );
    const count = (spy: typeof add, type: string) =>
      spy.mock.calls.filter((c) => c[0] === type).length;
    expect(count(add, "offline")).toBe(1);
    expect(count(add, "online")).toBe(1);
    unmount();
    expect(count(remove, "offline")).toBe(1);
    expect(count(remove, "online")).toBe(1);
  });

  it("renders accessibly and without fixed desktop-only widths on mobile", () => {
    renderApp();
    goOffline();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.className).toContain("px-6");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("No internet connection");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite");
  });
});
