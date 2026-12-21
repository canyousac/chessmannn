// @vitest-environment jsdom
/**
 * Both pills live inside the hero card; no screen shows a breadcrumb trail.
 *
 * The public/offline pill sits directly after the status pill inside the hero
 * card on the event and tournament detail screens, and those screens render no
 * breadcrumb navigation at all.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children?: React.ReactNode }) => <a {...props}>{children}</a>,
}));

import { EventHero } from "@/components/events/EventHero";
import { PublicVisibilityPill } from "@/components/common/PublicVisibilityPill";
import { TournamentHeader } from "@/components/tournaments/TournamentHeader";
import type { Tournament } from "@/services/tournament/tournaments.functions";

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

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const tournament = {
  id: "t1",
  name: "Blitz Open",
  slug: "blitz-open",
  status: "published",
  is_public: true,
  num_rounds: 3,
  current_round: 1,
  venue: null,
  start_date: null,
  end_date: null,
} as unknown as Tournament;

/** True when `after` follows `before` in document order. */
const follows = (before: Element, after: Element) =>
  Boolean(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("event hero", () => {
  it("shows the public/offline pill right after the status pill, before the actions", () => {
    const onToggle = vi.fn();
    render(
      <EventHero
        id="e1"
        name="Vishal chess"
        status="published"
        tournamentCount={4}
        visibility={<PublicVisibilityPill isPublic onToggle={onToggle} />}
        actions={<button type="button">Share</button>}
      />,
    );
    const hero = screen.getByRole("region", { name: "Event overview" });
    const status = within(hero).getByText("Published");
    const visibility = within(hero).getByRole("button", { name: "Public" });
    const share = within(hero).getByRole("button", { name: "Share" });
    expect(follows(status, visibility)).toBe(true);
    expect(follows(visibility, share)).toBe(true);
    expect(hero.querySelectorAll('[data-visibility="public"]')).toHaveLength(1);
    fireEvent.click(visibility);
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("navigation", { name: /breadcrumb/i })).toBeNull();
  });
});

describe("tournament hero", () => {
  it("keeps the pill inside the card and drops the breadcrumb trail", () => {
    const onSetPublic = vi.fn(async () => undefined);
    render(<TournamentHeader tournament={tournament} playerCount={12} onSetPublic={onSetPublic} />);
    expect(screen.queryByRole("navigation", { name: /breadcrumb/i })).toBeNull();
    expect(screen.queryByRole("link", { name: "Tournaments" })).toBeNull();
    const hero = screen.getByRole("region", { name: "Tournament overview" });
    const status = hero.querySelector("[data-tournament-status]") as Element;
    const visibility = within(hero).getByRole("button", { name: /^public/i });
    expect(follows(status, visibility)).toBe(true);
    expect(screen.getAllByRole("button", { name: /^public/i })).toHaveLength(1);
  });
});

describe("detail screens", () => {
  it("carry the pill into both heroes and keep no breadcrumb markup", () => {
    const eventRoute = read("src/routes/_authenticated/events.$id.tsx");
    const header = read("src/components/tournaments/TournamentHeader.tsx");
    expect(eventRoute).not.toContain("Breadcrumb");
    expect(eventRoute).not.toContain("<Link");
    expect(eventRoute.match(/visibility=\{visibilityPill\}/g)).toHaveLength(2);
    expect(header).not.toContain("CenterBreadcrumb");
    expect(header).not.toContain("tournamentsPath");
  });
});
