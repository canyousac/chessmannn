import { afterEach, describe, expect, it } from "vitest";
import { ARTWORK_THEMES_KEY, isArtworkThemesEnabled } from "@/lib/features/artwork-themes";

const REAL_WINDOW = globalThis.window;

function withStorage(value: string | null) {
  const store = new Map<string, string>();
  if (value !== null) store.set(ARTWORK_THEMES_KEY, value);
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, next: string) => void store.set(key, next),
    },
  };
  return store;
}

afterEach(() => {
  if (REAL_WINDOW === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = REAL_WINDOW;
});

describe("Artwork Themes default", () => {
  it("stays off on a device that never chose", () => {
    withStorage(null);
    expect(isArtworkThemesEnabled()).toBe(false);
  });

  it("turns on only after an explicit on", () => {
    withStorage("on");
    expect(isArtworkThemesEnabled()).toBe(true);
  });

  it("honours an explicit off", () => {
    withStorage("off");
    expect(isArtworkThemesEnabled()).toBe(false);
  });
});
