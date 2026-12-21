// @vitest-environment jsdom
// Rule: starring a card is a plain list feature, so it must be present on the
// classic (Artwork Themes off) pages too — on event header cards and standalone
// tournament cards, and never on tournament rows nested inside an event.
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return { ...actual, useRouter: () => ({ preloadRoute: async () => undefined }) };
});

import { EventGroup, StandaloneRow } from "@/components/classic/TournamentsBrowser";

const tournament = (id: string, name: string) =>
  ({
    id,
    organization_id: "org-1",
    owner_id: "user-1",
    name,
    slug: name.toLowerCase().replace(/\s+/g, "-"),
    registration_code: null,
    num_rounds: 5,
    pairing_system: "swiss",
    mode: "offline",
    tiebreak_order: [],
    status: "published",
    is_public: true,
    current_round: 0,
    player_fields: null,
    event_id: id === "t-1" || id === "t-2" ? "ev-1" : null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    player_count: 6,
  }) as never;

const event = {
  id: "ev-1",
  organization_id: "org-1",
  name: "Vishwanathan Memorial",
  slug: "visha",
  description: null,
  venue: null,
  venue_address: null,
  venue_maps_url: null,
  city: null,
  country: null,
  start_date: "2026-11-10",
  end_date: "2026-11-12",
  website: null,
  contact_email: null,
  status: "published",
  created_by: "user-1",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  section_count: 2,
} as never;

afterEach(cleanup);

describe("classic (Artwork Themes off) star control", () => {
  it("puts a star on the event header card and nowhere else in the group", () => {
    render(
      <EventGroup
        event={event}
        tournaments={[tournament("t-1", "Open"), tournament("t-2", "Under 12")]}
        onOpenEvent={() => {}}
        onOpenTournament={() => {}}
        starred
        onToggleStar={() => {}}
      />,
    );

    // The event header carries exactly one star, and it reports the saved state.
    const star = screen.getByRole("button", { name: "Unstar Vishwanathan Memorial" });
    expect(star).toHaveAttribute("aria-pressed", "true");

    // Nested tournament rows stay plain: no extra star anywhere in the card.
    expect(screen.getAllByRole("button", { name: /^(star|unstar) /i })).toHaveLength(1);
  });

  it("stars a standalone tournament card from its own star button", () => {
    const onToggleStar = vi.fn();
    render(
      <StandaloneRow
        tournament={tournament("t-3", "Blitz Open")}
        onOpen={() => {}}
        onToggleStar={onToggleStar}
      />,
    );

    const star = screen.getByRole("button", { name: "Star Blitz Open" });
    expect(star).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(star);
    expect(onToggleStar).toHaveBeenCalledTimes(1);
  });
});
