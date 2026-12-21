// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  attachStaleChunkRecovery,
  isStaleChunkError,
  recoverFromStaleChunk,
} from "@/lib/errors/stale-chunk";
import { entryBuildId } from "@/lib/errors/deployment-diagnostics";

const CHUNK_MESSAGE =
  "Failed to fetch dynamically imported module: /src/routes/_authenticated/workspace.tournaments.index.tsx?tsr-split=component";

let reload: ReturnType<typeof vi.fn>;
let detach: (() => void) | undefined;

function stubLocation() {
  reload = vi.fn();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { reload },
  });
}

/** A finished refresh: same tab and session storage, but a new document. */
function afterRefresh() {
  Object.defineProperty(window, "location", { configurable: true, value: { reload } });
}

function dispatch(name: string, init: Record<string, unknown> = {}) {
  const event = new Event(name);
  for (const [key, value] of Object.entries(init)) {
    Object.defineProperty(event, key, { value, configurable: true });
  }
  window.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  stubLocation();
  window.sessionStorage.clear();
});

afterEach(() => {
  detach?.();
  detach = undefined;
  vi.restoreAllMocks();
});

describe("isStaleChunkError", () => {
  it("recognises the message a vanished route chunk rejects with", () => {
    expect(isStaleChunkError(new TypeError(CHUNK_MESSAGE))).toBe(true);
    expect(isStaleChunkError(CHUNK_MESSAGE)).toBe(true);
    expect(isStaleChunkError(new Error("error loading dynamically imported module"))).toBe(true);
    expect(isStaleChunkError(new Error("Importing a module script failed."))).toBe(true);
  });

  it("does not treat ordinary failures as a missing chunk", () => {
    expect(isStaleChunkError(new Error("duplicate key value violates unique constraint"))).toBe(
      false,
    );
    expect(isStaleChunkError(new TypeError("Failed to fetch"))).toBe(false);
    expect(isStaleChunkError(null)).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
    expect(isStaleChunkError("")).toBe(false);
  });
});

describe("recoverFromStaleChunk", () => {
  it("reloads once per build entry", () => {
    expect(recoverFromStaleChunk()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    afterRefresh();
    expect(recoverFromStaleChunk()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not re-arm a broken build after time passes", () => {
    recoverFromStaleChunk();
    afterRefresh();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 120_000);
    expect(recoverFromStaleChunk()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("allows a different build entry to recover", () => {
    window.sessionStorage.setItem("cm.chunk-recovery.entries", JSON.stringify(["old-entry.js"]));
    expect(recoverFromStaleChunk()).toBe(true);
    expect(
      JSON.parse(window.sessionStorage.getItem("cm.chunk-recovery.entries") ?? "[]"),
    ).toContain(entryBuildId);
  });

  it("fails safely when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(recoverFromStaleChunk()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("refuses to reload offline", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(recoverFromStaleChunk()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("preserves entered information rather than automatically refreshing", () => {
    detach = attachStaleChunkRecovery();
    const input = document.createElement("input");
    document.body.append(input);
    input.value = "unsaved";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(recoverFromStaleChunk()).toBe(false);
    expect(input.value).toBe("unsaved");
    expect(reload).not.toHaveBeenCalled();
    input.remove();
  });
});

describe("attachStaleChunkRecovery", () => {
  it("recovers from every delivery shape a vanished chunk can take", () => {
    detach = attachStaleChunkRecovery();

    dispatch("vite:preloadError");
    expect(reload).toHaveBeenCalledTimes(1);

    window.sessionStorage.removeItem("cm.chunk-recovery.entries");
    afterRefresh();
    dispatch("error", { message: CHUNK_MESSAGE });
    expect(reload).toHaveBeenCalledTimes(2);

    window.sessionStorage.removeItem("cm.chunk-recovery.entries");
    afterRefresh();
    dispatch("unhandledrejection", { reason: new TypeError(CHUNK_MESSAGE) });
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it("leaves unrelated failures on screen instead of reloading", () => {
    detach = attachStaleChunkRecovery();

    dispatch("error", { message: "Cannot read properties of undefined" });
    dispatch("unhandledrejection", {
      reason: new Error("duplicate key value violates constraint"),
    });

    expect(reload).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("cm.chunk-recovery.entries")).toBeNull();
  });

  it("leaves preload failure propagation intact after recovery is exhausted", () => {
    detach = attachStaleChunkRecovery();
    const first = new Event("vite:preloadError", { cancelable: true });
    window.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(true);
    afterRefresh();
    const second = new Event("vite:preloadError", { cancelable: true });
    window.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("attaches listeners only once and cleans them up", () => {
    detach = attachStaleChunkRecovery();
    const duplicateDetach = attachStaleChunkRecovery();
    duplicateDetach();
    dispatch("vite:preloadError");
    expect(reload).toHaveBeenCalledTimes(1);
    detach();
    window.sessionStorage.clear();
    dispatch("vite:preloadError");
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("duplicate delivery of one stale-chunk failure", () => {
  it("reports recovery in progress to the error boundary instead of showing the error card", () => {
    expect(recoverFromStaleChunk()).toBe(true);
    // The root error boundary receives the same failure moments later.
    expect(recoverFromStaleChunk()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
