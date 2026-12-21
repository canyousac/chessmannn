// @vitest-environment jsdom
/**
 * Archive / restore / delete now sit at the end of the Tournament details
 * section.
 *
 * The panel is presentation-only, so this renders it for real and checks the
 * three things that matter: the card is the last one in the section, each
 * button only raises intent (the screen owns the mutation), and a button
 * inside the edit form never submits that form.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { TournamentDetailsPanel } from "@/components/tournaments/TournamentDetailsPanel";

const TOURNAMENT = {
  id: "t1",
  name: "City Open 2026",
  slug: "city-open-2026",
  status: "published",
};

/** The record the panel reads; tests flip `status` on it. */
let current = { ...TOURNAMENT };
const calls: string[] = [];

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (name: string) =>
    vi.fn(async () => {
      calls.push(name);
      return current;
    }),
}));

// The Featured section is a separate feature with its own tests; it pulls in
// server-function middleware these lifecycle tests do not stub.
vi.mock("@/components/events/FeaturedEventsSection", () => ({
  FeaturedEventsSection: () => null,
}));

vi.mock("@/components/tournaments/HomepageVisibilitySection", () => ({
  HomepageVisibilitySection: () => null,
}));

vi.mock("@/services/tournament/tournaments.functions", () => ({
  updateTournament: "updateTournament",
}));

vi.mock("@/hooks/useTournamentRegistration", () => ({
  useTournamentRegistration: () => ({ formId: null }),
}));

vi.mock("@/components/tournaments/TournamentFormFields", () => ({
  TournamentFormFields: () => (
    <div className="td-bento">
      <section className="td-card td-registration">Registration</section>
    </div>
  ),
  tournamentFormDefaults: (tournament: unknown) => tournament,
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderPanel(overrides: Record<string, unknown> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const props = {
    tournament: current as never,
    onCancel: vi.fn(),
    onArchive: vi.fn(),
    onRestore: vi.fn(),
    onDelete: vi.fn(),
    lifecycleBusy: false,
    ...overrides,
  };
  render(
    <QueryClientProvider client={qc}>
      <TournamentDetailsPanel {...(props as React.ComponentProps<typeof TournamentDetailsPanel>)} />
    </QueryClientProvider>,
  );
  return props;
}

afterEach(() => {
  cleanup();
  calls.length = 0;
  current = { ...TOURNAMENT };
});

describe("tournament details lifecycle card", () => {
  it("is the last card of the section", async () => {
    renderPanel();
    await screen.findByText("Delete tournament");
    const cards = Array.from(document.querySelectorAll(".td-card"));
    expect(cards.length).toBeGreaterThan(1);
    expect(cards[cards.length - 1]?.className).toContain("td-danger");
    const registration = cards.findIndex((c) => c.textContent?.includes("Registration"));
    expect(registration).toBeGreaterThanOrEqual(0);
    expect(registration).toBeLessThan(cards.length - 1);
  });

  it("only raises intent for archive and delete", async () => {
    const props = renderPanel();
    fireEvent.click(await screen.findByText("Archive tournament"));
    fireEvent.click(screen.getByText("Delete tournament"));
    expect(props.onArchive).toHaveBeenCalledTimes(1);
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(props.onRestore).not.toHaveBeenCalled();
    // A button inside the edit form must not save it.
    expect(calls.filter((c) => c === "updateTournament")).toHaveLength(0);
  });

  it("offers Restore instead of Archive once the tournament is archived", async () => {
    current = { ...TOURNAMENT, status: "archived" };
    const props = renderPanel({ tournament: current });
    fireEvent.click(await screen.findByText("Restore tournament"));
    expect(screen.queryByText("Archive tournament")).toBeNull();
    expect(screen.getByText("Archived")).toBeTruthy();
    expect(props.onRestore).toHaveBeenCalledTimes(1);
    expect(props.onArchive).not.toHaveBeenCalled();
  });

  it("disables both actions while a lifecycle request is in flight", async () => {
    const props = renderPanel({ lifecycleBusy: true });
    const archive = await screen.findByText("Archive tournament");
    const del = screen.getByText("Delete tournament");
    expect(archive.closest("button")?.disabled).toBe(true);
    expect(del.closest("button")?.disabled).toBe(true);
    fireEvent.click(archive);
    fireEvent.click(del);
    expect(props.onArchive).not.toHaveBeenCalled();
    expect(props.onDelete).not.toHaveBeenCalled();
  });
});
