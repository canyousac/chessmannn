// @vitest-environment jsdom
// Phase 6.1 — the redesigned Check-in Console renders the operational layout
// on top of the unchanged check-in data layer.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttendanceRow } from "@/lib/checkin/attendance";
import type { RegistrationStatus } from "@/services/registration/registration.types";

const TOURNAMENT_ID = "11111111-1111-4111-8111-111111111111";

const listCheckins = vi.fn();
const confirmFn = vi.fn();
const validateRegistrationFn = vi.fn();

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/services/checkin/checkin.functions", () => ({
  listTournamentCheckins: (...args: unknown[]) => listCheckins(...args),
  validateCheckInScan: vi.fn(),
  validateCheckInRegistration: (...args: unknown[]) => validateRegistrationFn(...args),
  confirmCheckIn: (...args: unknown[]) => confirmFn(...args),
  bulkCheckIn: vi.fn(),
  undoTournamentCheckIn: vi.fn(),
}));

const { CheckInPanel } = await import("@/components/checkin/CheckInPanel");

function row(index: number, overrides: Partial<AttendanceRow> = {}): AttendanceRow {
  return {
    registration_id: `reg-${index}`,
    full_name: `Player ${index}`,
    registration_number: `REG-${1000 + index}`,
    email: null,
    parent_name: null,
    phone: "+91 98765 43210",
    fide_id: null,
    rating: null,
    section: "Open",
    category: "U-18",
    status: "approved" as RegistrationStatus,
    payment_status: "approved",
    checked_in: false,
    checked_in_at: null,
    checked_in_by: null,
    method: null,
    ...overrides,
  };
}

const ROWS: AttendanceRow[] = [
  row(1, {
    full_name: "Arjun Kumar",
    checked_in: true,
    checked_in_at: "2026-08-24T09:04:00Z",
    method: "qr",
  }),
  row(2, { full_name: "Bhavna Rao" }),
  ...Array.from({ length: 12 }, (_, i) => row(i + 3, { full_name: `Player ${i + 3}` })),
];

function renderConsole(rows: AttendanceRow[] = ROWS) {
  listCheckins.mockResolvedValue(rows);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(
    <CheckInPanel
      tournamentId={TOURNAMENT_ID}
      tournamentName="Rapid Chess Championship 2026"
      round={1}
      date="2026-08-24"
      tournamentStatus="running"
    />,
    { wrapper },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => cleanup());

describe("check-in console", () => {
  it("renders the desk header with tournament context and open state", async () => {
    renderConsole();
    expect(await screen.findByRole("heading", { name: "Check-in" })).toBeTruthy();
    expect(screen.getByText(/Rapid Chess Championship 2026/)).toBeTruthy();
    expect(screen.getByText(/Round 1 •/)).toBeTruthy();
    // The desk-state pill is the status region; the persistent counter uses
    // aria-live="polite" and the loading skeleton is a transient status too,
    // so assert the pill by its accessible text.
    expect(
      screen.getAllByRole("status").some((el) => /Check-in open/i.test(el.textContent ?? "")),
    ).toBe(true);
    // The persistent attendance counter announces politely instead of adding a
    // second status region.
    const counter = document.querySelector('[aria-live="polite"][aria-atomic="true"]');
    expect(counter?.textContent).toMatch(/\d+\s*\/\s*\d+\s*checked in/i);
  });

  it("shows real counts in the status tabs", async () => {
    renderConsole();
    await screen.findAllByText("Arjun Kumar");
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]?.textContent).toBe(`All${ROWS.length}`);
    expect(tabs[1]?.textContent).toBe("Checked in1");
    expect(tabs[2]?.textContent).toBe(`Pending${ROWS.length - 1}`);
  });

  it("offers only the QR scanner and a single player search input", async () => {
    renderConsole();
    // The scan action is composed into the header from `sm` up and rendered as
    // a prominent bar below it; both exist in the DOM, CSS picks one.
    expect(
      (await screen.findAllByRole("button", { name: /start scanning/i })).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /search player/i })).toBeNull();
    expect(screen.getByLabelText("Search players")).toBeTruthy();
    // Only one player search input exists in the console.
    expect(screen.queryAllByLabelText("Search players")).toHaveLength(1);
  });

  it("filters the list from the search box", async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findAllByText("Arjun Kumar");
    await user.type(screen.getByLabelText("Search players"), "Bhavna");
    await waitFor(() =>
      expect(within(screen.getByRole("table")).queryByText("Arjun Kumar")).toBeNull(),
    );
    expect(within(screen.getByRole("table")).getByText("Bhavna Rao")).toBeTruthy();
  });

  it("switches to the checked-in tab", async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findAllByText("Arjun Kumar");
    await user.click(screen.getAllByRole("tab")[1]!);
    await waitFor(() =>
      expect(within(screen.getByRole("table")).queryByText("Bhavna Rao")).toBeNull(),
    );
    expect(within(screen.getByRole("table")).getByText("Arjun Kumar")).toBeTruthy();
  });

  it("offers Check In for pending players only", async () => {
    renderConsole();
    const table = await screen.findByRole("table");
    const arjun = within(table).getByText("Arjun Kumar").closest("tr")!;
    expect(within(arjun as HTMLElement).queryByRole("button", { name: "Check In" })).toBeNull();

    const bhavna = within(table).getByText("Bhavna Rao").closest("tr")!;
    expect(within(bhavna as HTMLElement).getByRole("button", { name: "Check In" })).toBeTruthy();
  });

  it("shows the check-in time for arrived players", async () => {
    renderConsole();
    const table = await screen.findByRole("table");
    const arjun = within(table).getByText("Arjun Kumar").closest("tr") as HTMLElement;
    expect(within(arjun).getByText(/\d{2}:\d{2}/)).toBeTruthy();
  });

  it("paginates large rosters with real totals", async () => {
    const user = userEvent.setup();
    renderConsole();
    expect(await screen.findByText(`Showing 1 to 10 of ${ROWS.length} players`)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Page 2" }));
    expect(
      await screen.findByText(`Showing 11 to ${ROWS.length} of ${ROWS.length} players`),
    ).toBeTruthy();
  });

  it("does not render the live activity panel in this layout", async () => {
    renderConsole();
    await screen.findByRole("table");
    expect(screen.queryByText("Live Activity")).toBeNull();
  });

  it("closes check-in behind a confirmation and disables scanning", async () => {
    const user = userEvent.setup();
    renderConsole();
    await user.click(await screen.findByRole("button", { name: /close check-in/i }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Close check-in",
      }),
    );
    await waitFor(() =>
      expect(
        screen.getAllByRole("status").some((el) => /Check-in closed/i.test(el.textContent ?? "")),
      ).toBe(true),
    );
    expect(
      screen
        .getAllByRole("button", { name: /start scanning/i })
        .every((el) => (el as HTMLButtonElement).disabled),
    ).toBe(true);
  });

  it("renders a closed desk for finished tournaments", async () => {
    listCheckins.mockResolvedValue(ROWS);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <CheckInPanel
          tournamentId={TOURNAMENT_ID}
          tournamentName="Rapid Chess Championship 2026"
          round={1}
          date="2026-08-24"
          tournamentStatus="finished"
        />
      </QueryClientProvider>,
    );
    expect((await screen.findByRole("status")).textContent).toMatch(/Check-in closed/i);
    expect(screen.queryByRole("button", { name: /close check-in/i })).toBeNull();
  });
});
