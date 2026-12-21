// @vitest-environment jsdom
// Rule: on /tournaments, tournament rows nested inside an event card carry no
// row-actions menu; standalone tournament cards keep their options menu.
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return { ...actual, useRouter: () => ({ preloadRoute: async () => undefined }) };
});

import { EventGroup, StandaloneRow } from "@/components/tournaments/TournamentsBrowser";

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

describe("/tournaments row actions", () => {
  it("renders nested event tournaments with no row-actions menu", () => {
    render(
      <EventGroup
        event={event}
        tournaments={[tournament("t-1", "Open"), tournament("t-2", "Under 12")]}
        onOpenEvent={() => {}}
        onOpenTournament={() => {}}
      />,
    );

    // The rows themselves are still there.
    expect(screen.getByText("OPEN")).toBeInTheDocument();
    expect(screen.getByText("UNDER 12")).toBeInTheDocument();

    // ...but no row carries a ⋮ actions trigger any more.
    expect(screen.queryByRole("button", { name: /^actions for /i })).toBeNull();
    expect(screen.queryByText("Delete tournament")).toBeNull();
    expect(screen.queryByText("Archive tournament")).toBeNull();
  });

  it("keeps the standalone card's options menu", () => {
    render(<StandaloneRow tournament={tournament("t-3", "Blitz Open")} onOpen={() => {}} />);

    expect(
      screen.getByRole("button", { name: "Tournament options for Blitz Open" }),
    ).toBeInTheDocument();
  });
});
