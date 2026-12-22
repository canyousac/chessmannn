// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  fetchTournaments: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => mocks.fetchTournaments,
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    search,
    children,
    ...rest
  }: {
    to: string;
    params?: { slug?: string };
    search?: { tab?: string };
    children?: ReactNode;
    className?: string;
  }) => {
    const path = to.replace("$slug", params?.slug ?? "");
    const query = search?.tab ? `?tab=${search.tab}` : "";
    return (
      <a href={`${path}${query}`} {...rest}>
        {children}
      </a>
    );
  },
}));

vi.mock("@/services/public/homepageTournaments.functions", () => ({
  getPublicHomepageTournaments: vi.fn(),
}));

// The shared header pulls appearance controls and their server functions.
vi.mock("@/components/public/PublicResultsHeader", () => ({
  PublicResultsHeader: () => null,
}));

import {
  EventCard,
  TournamentCard,
  TournamentDiscoveryPage,
} from "@/components/public/TournamentDiscoveryPage";
import { getRegistrationState } from "@/lib/public/discovery-state";
import type { HomepageTournament } from "@/services/public/homepageTournaments.functions";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const event: HomepageTournament = {
  submission_id: "event-submission",
  target_type: "event",
  tournament_id: null,
  event_id: "event-1",
  name: "Winter Open",
  slug: "winter-open",
  pairing_system: null,
  num_rounds: null,
  target_status: "registration",
  section_count: 3,
  sections: [
    { name: "Under-12 Rapid", category: "dutch_swiss" },
    { name: "Open Blitz", category: "round_robin" },
    { name: "Beginners Cup", category: "manual" },
  ],
  banner_url: null,
  start_date: "2026-12-28",
  end_date: "2026-12-30",
  venue: "RMZ Hall",
  city: "Bengaluru",
  academy_name: "Chess Academy",
  academy_logo: null,
  registration_available: true,
};

const tournament: HomepageTournament = {
  submission_id: "tournament-submission",
  target_type: "tournament",
  tournament_id: "tournament-1",
  event_id: null,
  name: "City Championship",
  slug: "city-championship",
  pairing_system: "dutch_swiss",
  num_rounds: 5,
  target_status: "registration",
  section_count: 0,
  sections: [],
  banner_url: null,
  start_date: "2026-12-28",
  end_date: "2026-12-29",
  venue: "RMZ Hall",
  city: "Bengaluru",
  academy_name: "Chess Academy",
  academy_logo: null,
  registration_available: true,
};

describe("event listing card", () => {
  it("shows one expandable tournament-count row with the real count and formats", () => {
    render(<EventCard event={event} />);

    expect(screen.getByText("Event")).toBeTruthy();
    expect(screen.getByText("Registration open")).toBeTruthy();
    expect(screen.getByText("Dec 28, 2026 – Dec 30, 2026")).toBeTruthy();
    expect(screen.getByText("RMZ Hall")).toBeTruthy();
    expect(screen.getByText("Bengaluru")).toBeTruthy();

    const toggle = screen.getByRole("button", { name: /Tournaments 3 Show all/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const list = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(list?.hasAttribute("hidden")).toBe(true);
    expect(list).not.toBeVisible();

    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: /Tournaments 3 Show less/ })).toBeTruthy();
    expect(list?.hasAttribute("hidden")).toBe(false);
    expect(list).toBeVisible();
    expect(screen.getByText("Under-12 Rapid")).toBeTruthy();
    expect(screen.getByText("Open Blitz")).toBeTruthy();
    expect(screen.getByText("Beginners Cup")).toBeTruthy();
    expect(screen.getByText("Round robin")).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(list?.hasAttribute("hidden")).toBe(true);
  });

  it("makes Register the primary link when registration is open", () => {
    render(<EventCard event={event} />);
    const register = screen.getByRole("link", { name: "Register" });
    expect(register.getAttribute("href")).toBe("/register/event/winter-open");
    expect(register.className).toContain("td-card-register-button");
    expect(screen.getByRole("link", { name: /View event/ }).getAttribute("href")).toBe(
      "/event/winter-open",
    );
  });

  it("does not render a Register action when registration is closed or unavailable", () => {
    const { rerender } = render(
      <EventCard event={{ ...event, registration_available: false, target_status: "running" }} />,
    );
    expect(screen.getByText("Registration closed")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Register" })).toBeNull();
    expect(screen.getByRole("link", { name: /View event/ })).toBeTruthy();

    rerender(
      <EventCard event={{ ...event, registration_available: false, target_status: "published" }} />,
    );
    expect(screen.getByText("Registration not available")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Register" })).toBeNull();
  });
});

describe("standalone tournament card", () => {
  it("uses the shared detail strip for dates, venue and field without inventing player counts", () => {
    render(<TournamentCard tournament={tournament} />);

    expect(screen.getByText("Tournament")).toBeTruthy();
    expect(screen.getByText("Registration open")).toBeTruthy();
    expect(screen.getByText("City Championship")).toBeTruthy();
    expect(screen.getByText("Dec 28, 2026 – Dec 29, 2026")).toBeTruthy();
    expect(screen.getByText("RMZ Hall")).toBeTruthy();
    expect(screen.getByText("Bengaluru")).toBeTruthy();
    expect(screen.getByText("Swiss")).toBeTruthy();
    expect(screen.getByText("5 rounds")).toBeTruthy();
    expect(screen.queryByText(/players/)).toBeNull();

    expect(screen.getByRole("link", { name: "Register" }).getAttribute("href")).toBe(
      "/t/city-championship/register",
    );
    expect(screen.getByRole("link", { name: /View tournament/ }).getAttribute("href")).toBe(
      "/t/city-championship?tab=results",
    );
  });

  it("derives registration state from the authoritative availability flag and lifecycle", () => {
    expect(getRegistrationState(tournament)).toEqual({
      key: "open",
      label: "Registration open",
    });
    expect(
      getRegistrationState({
        ...tournament,
        registration_available: false,
        target_status: "running",
      }),
    ).toEqual({ key: "closed", label: "Registration closed" });
    expect(
      getRegistrationState({
        ...tournament,
        registration_available: false,
        target_status: "published",
      }),
    ).toEqual({ key: "unavailable", label: "Registration not available" });
  });
});

describe("discovery search and filter toolbar", () => {
  function renderPage() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TournamentDiscoveryPage />
      </QueryClientProvider>,
    );
    return client;
  }

  it("applies search on Enter and location from the filter popover", async () => {
    mocks.fetchTournaments.mockResolvedValue({ items: [event], total: 1 });
    const client = renderPage();

    await waitFor(() => expect(mocks.fetchTournaments).toHaveBeenCalled());
    expect(mocks.fetchTournaments.mock.calls[0]?.[0].data).toMatchObject({
      search: "",
      location: "",
      status: "all",
      format: "",
      dateFrom: null,
      dateTo: null,
      limit: 40,
      offset: 0,
    });

    const search = screen.getByRole("searchbox", {
      name: "Search tournaments, events or academies",
    });
    fireEvent.change(search, { target: { value: "  winter  " } });
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() =>
      expect(mocks.fetchTournaments.mock.calls.at(-1)?.[0].data.search).toBe("winter"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Filter tournaments and events" }));
    const location = await screen.findByLabelText("Location");
    fireEvent.change(location, { target: { value: "  Mumbai " } });
    fireEvent.keyDown(location, { key: "Enter" });
    await waitFor(() =>
      expect(mocks.fetchTournaments.mock.calls.at(-1)?.[0].data.location).toBe("Mumbai"),
    );

    const filterButton = screen.getByRole("button", { name: "Filter tournaments and events" });
    expect(filterButton.textContent).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => {
      const liveKeys = client
        .getQueryCache()
        .getAll()
        .filter((query) => query.state.status === "success" && query.isActive());
      expect(liveKeys.length).toBeGreaterThan(0);
      for (const query of liveKeys) {
        const applied = query.queryKey[2] as { search: string; location: string };
        expect(applied.search).toBe("");
        expect(applied.location).toBe("");
      }
    });
    expect(filterButton.textContent).toBe("");
    expect((search as HTMLInputElement).value).toBe("");
  });
});
