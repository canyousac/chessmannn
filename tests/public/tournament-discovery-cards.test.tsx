// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  fetchTournaments: vi.fn(),
  navigate: vi.fn(),
  addGuestHype: vi.fn(),
  session: null as null | { user: { id: string } },
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  Link: ({
    to,
    params,
    search,
    children,
    ...rest
  }: {
    to: string;
    params?: { slug?: string };
    search?: Record<string, string | undefined>;
    children?: ReactNode;
    className?: string;
  }) => {
    const path = to.replace("$slug", params?.slug ?? "");
    const query = search
      ? new URLSearchParams(
          Object.entries(search).flatMap(([key, value]) =>
            value === undefined ? [] : [[key, value]],
          ),
        ).toString()
      : "";
    return (
      <a href={`${path}${query ? `?${query}` : ""}`} {...rest}>
        {children}
      </a>
    );
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: mocks.session } })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  },
}));

vi.mock("@/services/public/homepageTournaments.functions", () => ({
  getPublicHomepageTournaments: (...args: unknown[]) => mocks.fetchTournaments(...args),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
}));

vi.mock("@/services/public/listingHypes.functions", () => ({
  addListingHype: vi.fn(),
  removeListingHype: vi.fn(),
  addGuestListingHype: (...args: unknown[]) => mocks.addGuestHype(...args),
  getListingHypeStates: vi.fn(),
}));

// The discovery header keeps the appearance button, which pulls its own server functions.
vi.mock("@/components/public/PublicAppearanceControls", () => ({
  PublicAppearanceMenuButton: () => <button type="button" aria-label="Open appearance menu" />,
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
  mocks.session = null;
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
  academy_verified: true,
  registration_available: true,
  hype_count: 128,
  viewer_hyped: false,
};

function calendarDate(daysFromToday: number) {
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  return new Date(today.getTime() + daysFromToday * 86_400_000).toISOString().slice(0, 10);
}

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
  academy_verified: false,
  registration_available: true,
  hype_count: 42,
  viewer_hyped: false,
};

describe("event listing card", () => {
  it("floats the registration pill over the banner and drops the type label", () => {
    const { container } = render(
      <EventCard event={{ ...event, banner_url: "https://example.test/banner.jpg" }} />,
    );

    const badge = screen.getByText("Registration open");
    const banner = screen.getByRole("img", { name: "Winter Open event banner" });
    const frame = banner.closest(".td-event-banner-frame");
    const overlay = badge.closest(".td-card-overlay");
    expect(frame).not.toBeNull();
    expect(overlay).not.toBeNull();
    expect(frame?.contains(overlay as Node)).toBe(true);
    expect(overlay?.contains(badge)).toBe(true);
    expect(container.querySelector(".td-card-top")).toBeNull();
    expect(screen.queryByText("Event")).toBeNull();
    expect(screen.queryByText("EVENT")).toBeNull();
    expect(screen.queryByText("Tournament")).toBeNull();
  });

  it("shows the verified seal only for a verified academy", () => {
    const { rerender } = render(<EventCard event={event} />);
    expect(screen.getByText("Verified organiser")).toBeTruthy();

    rerender(<EventCard event={{ ...event, academy_verified: false }} />);
    expect(screen.queryByText("Verified organiser")).toBeNull();
  });

  it("shows one expandable tournament-count row with the real count and formats", () => {
    render(<EventCard event={event} />);

    expect(screen.getByText("Registration open")).toBeTruthy();
    expect(screen.getByText("Dec 28, 2026 – Dec 30, 2026")).toBeTruthy();
    expect(screen.getByText("RMZ Hall")).toBeTruthy();
    expect(screen.getByText("Bengaluru")).toBeTruthy();
    expect(screen.queryByText("Field")).toBeNull();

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

  it("shows Register as the only action and makes the whole card follow it when registration is open", () => {
    const { container } = render(<EventCard event={event} />);
    const register = screen.getByRole("link", { name: "Register" });
    expect(register.getAttribute("href")).toBe("/register/event/winter-open");
    expect(register.className).toContain("td-card-view-link");
    expect(register.className).toContain("td-card-register-button");
    expect(screen.queryByRole("link", { name: /View event/ })).toBeNull();
    const hitarea = container.querySelector(".td-card-hitarea");
    expect(hitarea?.getAttribute("href")).toBe("/register/event/winter-open");
    expect(hitarea?.getAttribute("aria-label")).toBe("Register for Winter Open");
  });

  it("shows the Join the Hype pill with the real count", () => {
    render(<EventCard event={event} />);
    const hype = screen.getByRole("button", { name: /Join the Hype/ });
    expect(hype.getAttribute("aria-pressed")).toBe("false");
    expect(hype.textContent).toContain("Join the Hype");
    expect(hype.textContent).toContain("· 128");
  });

  it("places the Hype pill on the right of the academy row, not in the action area", () => {
    const { container } = render(<EventCard event={event} />);
    const hype = screen.getByRole("button", { name: /Join the Hype/ });
    const academyRow = container.querySelector(".td-academy-row");
    const academyLine = container.querySelector(".td-academy-line");
    const hypeSlot = container.querySelector(".td-academy-hype");

    expect(academyRow).not.toBeNull();
    expect(academyLine?.textContent).toContain("Chess Academy");
    expect(academyLine?.textContent).toContain("Verified organiser");
    expect(hypeSlot?.contains(hype)).toBe(true);
    expect(academyRow?.contains(hype)).toBe(true);
    expect(container.querySelector(".td-card-actions")?.contains(hype)).toBe(false);
    expect(container.querySelectorAll(".hype-pill")).toHaveLength(1);
    expect(
      academyLine?.compareDocumentPosition(hype) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("records one anonymous hype from a card and updates its count immediately", async () => {
    mocks.addGuestHype.mockResolvedValue({
      hype_count: 129,
      viewer_hyped: true,
      already_hyped: false,
    });
    render(<EventCard event={event} />);

    fireEvent.click(screen.getByRole("button", { name: /Join the Hype/ }));

    await waitFor(() => expect(screen.getByRole("button", { name: /Hyped/ })).toBeTruthy());
    expect(mocks.addGuestHype).toHaveBeenCalledWith({
      data: { listing_type: "event", listing_id: "event-1" },
    });
    expect(screen.getByRole("button", { name: /Hyped/ }).textContent).toContain("· 129");
  });

  it("shows View event only when registration is closed or unavailable", () => {
    const { container, rerender } = render(
      <EventCard event={{ ...event, registration_available: false, target_status: "running" }} />,
    );
    expect(screen.getByText("Registration closed")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Register" })).toBeNull();
    const view = screen.getByRole("link", { name: "View event" });
    expect(view.getAttribute("href")).toBe("/event/winter-open");
    expect(view.className).toContain("td-card-view-link");
    expect(container.querySelector(".td-card-hitarea")?.getAttribute("href")).toBe(
      "/event/winter-open",
    );

    rerender(
      <EventCard event={{ ...event, registration_available: false, target_status: "published" }} />,
    );
    expect(screen.getByText("Registration not available")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Register" })).toBeNull();
    expect(screen.getByRole("link", { name: "View event" }).getAttribute("href")).toBe(
      "/event/winter-open",
    );
  });
});

describe("standalone tournament card", () => {
  it("uses the same glass registration pill as event cards", () => {
    render(<TournamentCard tournament={tournament} />);

    const badge = screen.getByText("Registration open");
    expect(badge.className).toContain("td-registration-badge");
    expect(badge.getAttribute("data-registration-state")).toBe("open");
  });

  it("shows dates and venue without a Field column or type label", () => {
    render(<TournamentCard tournament={tournament} />);

    expect(screen.queryByText("Tournament")).toBeNull();
    expect(screen.getByText("Registration open")).toBeTruthy();
    expect(screen.getByText("City Championship")).toBeTruthy();
    expect(screen.getByText("Dec 28, 2026 – Dec 29, 2026")).toBeTruthy();
    expect(screen.getByText("RMZ Hall")).toBeTruthy();
    expect(screen.getByText("Bengaluru")).toBeTruthy();
    expect(screen.queryByText("Field")).toBeNull();
    expect(screen.queryByText("Swiss")).toBeNull();
    expect(screen.queryByText("5 rounds")).toBeNull();
    expect(screen.queryByText(/players/)).toBeNull();
    expect(screen.queryByText("Verified organiser")).toBeNull();
    expect(screen.queryByRole("button", { name: /Tournaments/ })).toBeNull();

    const register = screen.getByRole("link", { name: "Register" });
    expect(register.getAttribute("href")).toBe("/t/city-championship/register");
    expect(screen.queryByRole("link", { name: /View tournament/ })).toBeNull();
    const hype = screen.getByRole("button", { name: /Join the Hype/ });
    expect(hype.textContent).toContain("· 42");
  });

  it("switches a closed tournament card to View tournament for both the button and card click", () => {
    const { container } = render(
      <TournamentCard
        tournament={{
          ...tournament,
          registration_available: false,
          target_status: "running",
        }}
      />,
    );
    expect(screen.queryByRole("link", { name: "Register" })).toBeNull();
    const view = screen.getByRole("link", { name: "View tournament" });
    expect(view.getAttribute("href")).toBe("/t/city-championship?tab=results");
    expect(container.querySelector(".td-card-hitarea")?.getAttribute("href")).toBe(
      "/t/city-championship?tab=results",
    );
  });

  it("uses calendar-day countdown wording without negative values", () => {
    const { rerender } = render(
      <TournamentCard
        tournament={{ ...tournament, start_date: calendarDate(19), end_date: calendarDate(20) }}
      />,
    );
    expect(screen.getByText("19 days left")).toBeTruthy();
    expect(screen.queryByText(/Starts in/)).toBeNull();

    rerender(
      <TournamentCard
        tournament={{ ...tournament, start_date: calendarDate(1), end_date: calendarDate(1) }}
      />,
    );
    expect(screen.getByText("1 day left")).toBeTruthy();

    rerender(
      <TournamentCard
        tournament={{ ...tournament, start_date: calendarDate(0), end_date: calendarDate(0) }}
      />,
    );
    expect(screen.getByText("Starts today")).toBeTruthy();

    rerender(
      <TournamentCard
        tournament={{
          ...tournament,
          start_date: calendarDate(-2),
          end_date: calendarDate(2),
          target_status: "running",
        }}
      />,
    );
    expect(screen.getByText("Live now")).toBeTruthy();

    rerender(
      <TournamentCard
        tournament={{
          ...tournament,
          start_date: calendarDate(-5),
          end_date: calendarDate(-1),
        }}
      />,
    );
    expect(screen.getByText("Started")).toBeTruthy();
    expect(screen.queryByText(/-\d/)).toBeNull();

    rerender(<TournamentCard tournament={{ ...tournament, start_date: null, end_date: null }} />);
    expect(screen.queryByText(/days? left|Starts today|Live now|Started|Ongoing/)).toBeNull();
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

describe("discovery page header and heading", () => {
  function renderPage() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TournamentDiscoveryPage />
      </QueryClientProvider>,
    );
  }

  it("keeps only the brand and a Tournaments heading without navigation or listing counts", async () => {
    window.history.replaceState({}, "", "/tournaments");
    mocks.fetchTournaments.mockResolvedValue({ items: [event, tournament], total: 2 });
    renderPage();

    await screen.findByText("Winter Open");
    expect(screen.getByRole("link", { name: "ChessManager home" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("img", { name: "chessmanager.in" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Tournaments" })).toBeTruthy();
    for (const name of ["Tournaments", "Features", "How it works", "Docs"]) {
      expect(screen.queryByRole("link", { name })).toBeNull();
    }
    expect(screen.queryByText(/\d+ listings?/)).toBeNull();
    expect(screen.queryByText("Discover Chess Tournaments and Events")).toBeNull();
    expect(screen.queryByText(/multi-tournament events/i)).toBeNull();
    expect(screen.getAllByText("Registration open")).toHaveLength(2);

    const login = screen.getByRole("link", { name: "Login to ChessManager" });
    expect(login.getAttribute("href")).toBe("/auth?redirect=%2Ftournaments");
    const menu = screen.getByRole("button", { name: "Open appearance menu" });
    expect(login.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the workspace control instead of Login for an authenticated visitor", async () => {
    mocks.session = { user: { id: "user-1" } };
    mocks.fetchTournaments.mockResolvedValue({ items: [event], total: 1 });
    renderPage();

    const workspace = await screen.findByRole("link", {
      name: "Open your ChessManager workspace",
    });
    expect(workspace.getAttribute("href")).toBe("/workspace/tournaments");
    expect(screen.queryByRole("link", { name: "Login to ChessManager" })).toBeNull();
  });

  it("sends the Most hyped sort to discovery and includes it in active filters", async () => {
    mocks.fetchTournaments.mockResolvedValue({ items: [event], total: 1 });
    renderPage();
    await waitFor(() => expect(mocks.fetchTournaments).toHaveBeenCalled());
    expect(mocks.fetchTournaments.mock.calls[0]?.[0].data.sort).toBe("default");

    fireEvent.click(screen.getByRole("button", { name: "Filter tournaments and events" }));
    const sort = await screen.findByLabelText("Sort tournaments");
    fireEvent.click(sort);
    fireEvent.click(await screen.findByRole("option", { name: "Most hyped" }));

    await waitFor(() =>
      expect(mocks.fetchTournaments.mock.calls.at(-1)?.[0].data.sort).toBe("hyped"),
    );
    expect(screen.getByRole("button", { name: "Filter tournaments and events" }).textContent).toBe(
      "1",
    );
  });
});

describe("discovery card layout styles", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles/tournament-discovery.css"), "utf8");

  it("frosts the registration pill with a prefixed backdrop filter", () => {
    expect(css).toMatch(
      /\.td-discovery \.td-registration-badge\s*\{[^}]*-webkit-backdrop-filter:\s*blur\([^)]*\)[^}]*backdrop-filter:\s*blur\(/s,
    );
  });

  it("removes the card padding around the banner and clips its top corners", () => {
    expect(css).toMatch(
      /\.td-event-banner-frame\s*\{[^}]*margin:\s*-1rem -1rem 0[^}]*border-radius:[^}]*overflow:\s*hidden/s,
    );
  });

  it("positions the status overlay absolutely inside the banner", () => {
    expect(css).toMatch(/\.td-card-overlay\s*\{[^}]*position:\s*absolute/s);
  });

  it("keeps the academy identity on the left and the Hype pill right-aligned in the same row", () => {
    expect(css).toMatch(
      /\.td-academy-row\s*\{[^}]*display:\s*flex[^}]*justify-content:\s*space-between/s,
    );
    expect(css).toMatch(/\.td-academy-hype\s*\{[^}]*margin-left:\s*auto/s);
    expect(css).toMatch(/\.td-academy-row\s+\.td-academy-line\s*\{[^}]*min-width:\s*0/s);
  });

  it("centers the card action and sizes the Register button to roughly 75% of the card width", () => {
    expect(css).toMatch(/\.td-card-actions\s*\{[^}]*justify-content:\s*center/s);
    expect(css).toMatch(/\.td-card-view\s*\{[^}]*width:\s*75%[^}]*max-width:\s*22rem/s);
    expect(css).toMatch(/\.td-card-view-link\s*\{[^}]*width:\s*100%[^}]*min-height:\s*2\.75rem/s);
    expect(css).toMatch(/\.td-card-view-link\s*\{[^}]*justify-content:\s*center/s);
  });
});
