// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  useCardArtVariations,
  useCardColorOverrides,
} from "@/components/events/tournament-card-theme";
import { artworkColor, assignCardThemes } from "@/lib/events/card-themes";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("returning from green to blue advances only that card's artwork and survives reload", () => {
  const { result, unmount } = renderHook(() => useCardArtVariations());
  const before = assignCardThemes([{ id: "a" }, { id: "b" }]);
  act(() => result.current.shuffleArt("a", "#16a34a"));
  act(() => result.current.shuffleArt("a", "#2563eb"));
  expect(result.current.variations.a).toEqual({ "#16a34a": 1, "#2563eb": 1 });
  expect(result.current.variations.b).toBeUndefined();
  const after = assignCardThemes([
    { id: "a", artVariation: result.current.variations.a["#2563eb"] },
    { id: "b" },
  ]);
  expect(after[0].art.id).not.toBe(before[0].art.id);
  expect(after[1]).toEqual(before[1]);
  unmount();
  const restored = renderHook(() => useCardArtVariations());
  expect(restored.result.current.variations.a["#2563eb"]).toBe(1);
});

it("retains explicit artwork when an automatic variation changes", () => {
  const [theme] = assignCardThemes([{ id: "a", art: "green_hills", artVariation: 7 }]);
  expect(theme.art.name).toBe("green_hills");
});

it("artwork-only colour changes preserve the theme, design and other cards", () => {
  const hook = renderHook(() => ({
    theme: useCardColorOverrides(),
    art: useCardColorOverrides("tp-art-colors"),
  }));
  act(() => hook.result.current.theme.setColor("a", "#ef4444"));
  const before = assignCardThemes([{ id: "a" }, { id: "b" }], hook.result.current.theme.overrides);
  act(() => hook.result.current.art.setColor("a", "#16a34a"));
  const after = assignCardThemes([{ id: "a" }, { id: "b" }], hook.result.current.theme.overrides);
  expect(after).toEqual(before);
  expect(after[0].color).toBe("#ef4444");
  expect(artworkColor(after[0], hook.result.current.art.overrides.a)).toBe("#16a34a");
  expect(hook.result.current.art.overrides.b).toBeUndefined();
  hook.unmount();
  const restored = renderHook(() => ({
    theme: useCardColorOverrides(),
    art: useCardColorOverrides("tp-art-colors"),
  }));
  expect(restored.result.current.theme.overrides.a).toBe("#ef4444");
  expect(restored.result.current.art.overrides.a).toBe("#16a34a");
});

it("changing a design cannot change its card theme", () => {
  const [theme] = assignCardThemes([{ id: "a", art: "earthy_shapes" }], { a: "#ef4444" });
  expect(theme.color).toBe("#ef4444");
  expect(theme.art.name).toBe("earthy_shapes");
});
