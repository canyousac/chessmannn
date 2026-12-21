// @vitest-environment jsdom
/**
 * Archive / restore / delete now sit at the end of the Event details section.
 *
 * The panel is presentation-only, so this renders it for real and checks the
 * three things that matter: the card is the last one in the section, each button
 * only raises intent (the screen owns the mutation), and a button inside the
 * edit form never submits that form.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { EventDetailsPanel } from "@/components/events/EventDetailsPanel";

const EVENT = {
  id: "e1",
  organization_id: "o1",
  name: "Hyderabad Chess Festival 2026",
  slug: "hyderabad-chess-festival-2026",
  description: null,
  venue: "Community hall",
  venue_address: null,
  venue_maps_url: null,
  city: "Hyderabad",
  country: "India",
  start_date: "2026-08-23",
  end_date: "2026-08-25",
  website: null,
  contact_email: null,
  status: "published",
  created_by: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

/** The row the panel reads; tests flip `status` on it. */
let current = { ...EVENT };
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

vi.mock("@/services/events/events.functions", () => ({
  getEvent: "getEvent",
  updateEvent: "updateEvent",
}));

vi.mock("@/components/events/EventRegistrationSettingsCard", () => ({
  EventRegistrationSettingsCard: () => <div>registration</div>,
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderPanel(overrides: Record<string, unknown> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const props = {
    id: "e1",
    onCancel: vi.fn(),
    onArchive: vi.fn(),
    onRestore: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };
  render(
    <QueryClientProvider client={qc}>
      <EventDetailsPanel {...(props as React.ComponentProps<typeof EventDetailsPanel>)} />
    </QueryClientProvider>,
  );
  return props;
}

afterEach(() => {
  cleanup();
  calls.length = 0;
  current = { ...EVENT };
});

describe("event details lifecycle card", () => {
  it("is the last card of the section", async () => {
    renderPanel();
    await screen.findByText("Delete event");
    const cards = Array.from(document.querySelectorAll(".ed-bento > *"));
    expect(cards.length).toBeGreaterThan(1);
    expect(cards[cards.length - 1]?.className).toContain("ed-k-danger");
    const registration = cards.findIndex((c) => c.textContent?.includes("registration"));
    expect(registration).toBeGreaterThanOrEqual(0);
    expect(registration).toBeLessThan(cards.length - 1);
  });

  it("only raises intent for archive and delete", async () => {
    const props = renderPanel();
    fireEvent.click(await screen.findByText("Archive event"));
    fireEvent.click(screen.getByText("Delete event"));
    expect(props.onArchive).toHaveBeenCalledTimes(1);
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(props.onRestore).not.toHaveBeenCalled();
    // A button inside the edit form must not save it.
    expect(calls.filter((c) => c === "updateEvent")).toHaveLength(0);
  });

  it("offers Restore instead of Archive once the event is archived", async () => {
    current = { ...EVENT, status: "archived" };
    const props = renderPanel();
    fireEvent.click(await screen.findByText("Restore event"));
    expect(screen.queryByText("Archive event")).toBeNull();
    expect(screen.getByText("Archived")).toBeTruthy();
    expect(props.onRestore).toHaveBeenCalledTimes(1);
    expect(props.onArchive).not.toHaveBeenCalled();
  });

  it("disables both actions while a lifecycle request is in flight", async () => {
    const props = renderPanel({ lifecycleBusy: true });
    const archive = await screen.findByText("Archive event");
    const del = screen.getByText("Delete event");
    expect(archive.closest("button")?.disabled).toBe(true);
    expect(del.closest("button")?.disabled).toBe(true);
    fireEvent.click(archive);
    fireEvent.click(del);
    expect(props.onArchive).not.toHaveBeenCalled();
    expect(props.onDelete).not.toHaveBeenCalled();
  });
});
