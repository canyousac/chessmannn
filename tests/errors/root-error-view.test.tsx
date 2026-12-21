// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const report = vi.fn();
vi.mock("@/lib/lovable-error-reporting", () => ({
  reportLovableError: (...args: unknown[]) => report(...args),
}));

import { AppLoadingScreen, RootErrorView } from "@/components/errors/RootErrorView";
import { isStaleChunkError } from "@/lib/errors/stale-chunk";
import { entryBuildId } from "@/lib/errors/deployment-diagnostics";

const CHUNK = new TypeError("Failed to fetch dynamically imported module: /assets/x.js");
let reload: ReturnType<typeof vi.fn>;

beforeEach(() => {
  reload = vi.fn();
  Object.defineProperty(window, "location", { configurable: true, value: { reload } });
  window.sessionStorage.clear();
  report.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RootErrorView", () => {
  it("shows the recovery screen, not the fatal card, for a stale chunk and reloads once", () => {
    render(<RootErrorView error={CHUNK} onRetry={() => {}} />);
    expect(screen.getByRole("status").textContent).toMatch(/latest version/);
    expect(screen.queryByText("This page didn't load")).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(report).not.toHaveBeenCalled();
  });

  it("falls back to the error card instead of looping when recovery already ran", () => {
    window.sessionStorage.setItem("cm.chunk-recovery.entries", JSON.stringify([entryBuildId]));
    render(<RootErrorView error={CHUNK} onRetry={() => {}} />);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText("This page didn't load")).toBeTruthy();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("renders and reports genuine errors with a working retry", () => {
    const onRetry = vi.fn();
    render(<RootErrorView error={new Error("boom")} onRetry={onRetry} />);
    expect(screen.getByText("This page didn't load")).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Try again"));
    expect(onRetry).toHaveBeenCalled();
  });

  it("does not reload for API, network or auth failures", () => {
    for (const e of [
      new TypeError("Failed to fetch"),
      new Error("JWT expired"),
      new Error("403"),
    ]) {
      expect(isStaleChunkError(e)).toBe(false);
    }
    render(<RootErrorView error={new TypeError("Failed to fetch")} onRetry={() => {}} />);
    expect(reload).not.toHaveBeenCalled();
  });

  it("recognises browser variants", () => {
    for (const m of [
      "error importing module script",
      "Failed to load module script: Expected a JavaScript module script",
      "Unable to preload CSS for /assets/a.css",
    ]) {
      expect(isStaleChunkError(new Error(m))).toBe(true);
    }
    expect(isStaleChunkError(Object.assign(new Error("x"), { name: "ChunkLoadError" }))).toBe(true);
  });
});

describe("AppLoadingScreen", () => {
  it("renders an accessible pending state", () => {
    render(<AppLoadingScreen />);
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });
});
