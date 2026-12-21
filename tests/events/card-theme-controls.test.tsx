// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  EventTournamentsPanel,
  type TournamentCardSection,
} from "@/components/events/EventTournamentsPanel";
import { ART_MATCH_THRESHOLD, colorDistance } from "@/lib/events/card-themes";
import { CORNER_ART } from "@/lib/events/corner-art-manifest";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      text: async () => '<svg xmlns="http://www.w3.org/2000/svg" />',
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("a new theme replaces pinned artwork, while artwork-only colour preserves theme and design", async () => {
  localStorage.setItem("tp-art", JSON.stringify({ a: "earthy_shapes" }));
  localStorage.setItem("tp-art-colors", JSON.stringify({ a: "#ef4444" }));
  const sections = [
    {
      id: "a",
      name: "First",
      art: "earthy_shapes",
      num_rounds: 5,
      current_round: 0,
      player_count: 27,
    },
    { id: "b", name: "Second", num_rounds: 5, current_round: 0, player_count: 10 },
  ] as TournamentCardSection[];
  const props = {
    sections,
    event: null,
    loading: false,
    canManage: true,
    attachable: [],
    attachPending: false,
    onOpen: vi.fn(),
    onNew: vi.fn(),
    onAttach: vi.fn(),
    onDetach: vi.fn(),
  };
  const view = render(<EventTournamentsPanel {...props} />);
  const cards = view.container.querySelectorAll<HTMLElement>(".tp-card");
  await waitFor(() => expect(cards[0].querySelector("img")).toBeTruthy());
  const neighbour = cards[1].style.getPropertyValue("--c");
  fireEvent.click(screen.getByRole("button", { name: "More actions for First" }));
  fireEvent.click(screen.getByRole("button", { name: "Theme color #16a34a", exact: true }));
  expect(cards[0].style.getPropertyValue("--c")).toBe("#16a34a");
  expect(JSON.parse(localStorage.getItem("tp-art") || "{}").a).toBeUndefined();
  expect(JSON.parse(localStorage.getItem("tp-art-colors") || "{}").a).toBeUndefined();
  await waitFor(() =>
    expect(cards[0].querySelector("img")?.getAttribute("src")).toMatch(/corner-art/),
  );
  const original = cards[0].querySelector("img")?.getAttribute("src");
  const matched = CORNER_ART.find((art) => original?.includes(art.path));
  expect(matched).toBeDefined();
  expect(colorDistance("#16a34a", matched?.color ?? "#000000")).toBeLessThanOrEqual(
    ART_MATCH_THRESHOLD,
  );
  fireEvent.click(screen.getByRole("button", { name: "Artwork color #ef4444", exact: true }));
  expect(cards[0].style.getPropertyValue("--c")).toBe("#16a34a");
  expect(cards[1].style.getPropertyValue("--c")).toBe(neighbour);
  expect(JSON.parse(localStorage.getItem("tp-art-colors") || "{}").a).toBe("#ef4444");
  expect(JSON.parse(localStorage.getItem("tp-art") || "{}").a).toBeUndefined();
  view.unmount();
  const restored = render(<EventTournamentsPanel {...props} />);
  await waitFor(() =>
    expect(
      restored.container.querySelector<HTMLElement>(".tp-card")?.style.getPropertyValue("--c"),
    ).toBe("#16a34a"),
  );
});
