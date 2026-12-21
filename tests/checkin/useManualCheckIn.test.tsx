// @vitest-environment jsdom
// Phase 6.0 Sprint 3 — manual check-in and live search through the hook.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { AttendanceRow } from "@/lib/checkin/attendance";
import type { RegistrationStatus } from "@/services/registration/registration.types";

const TOURNAMENT_ID = "11111111-1111-4111-8111-111111111111";
const ADA_ID = "33333333-3333-4333-8333-333333333333";
const BOB_ID = "44444444-4444-4444-8444-444444444444";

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

const { useTournamentCheckIn, SEARCH_DEBOUNCE_MS } = await import("@/hooks/useTournamentCheckIn");

function row(overrides: Partial<AttendanceRow> = {}): AttendanceRow {
  return {
    registration_id: ADA_ID,
    full_name: "Ada Lovelace",
    registration_number: "CM-0001",
    email: "ada@example.com",
    parent_name: "Byron Lovelace",
    phone: "+91 98765 43210",
    fide_id: "1234567",
    rating: 1820,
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

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function mounted(rows: AttendanceRow[]) {
  listCheckins.mockResolvedValue(rows);
  const rendered = renderHook(() => useTournamentCheckIn(TOURNAMENT_ID), { wrapper });
  await waitFor(() => expect(rendered.result.current.rows).toHaveLength(rows.length));
  return rendered;
}

describe("manual check-in", () => {
  it("submits the manual method and refetches the roster", async () => {
    confirmFn.mockResolvedValue({
      kind: "checked_in",
      player: { registration_id: ADA_ID, full_name: "Ada Lovelace" },
      attendance: {
        checked_in_at: "2026-03-01T08:00:00Z",
        checked_in_by_self: true,
        method: "manual",
      },
    });
    const { result } = await mounted([row()]);

    const outcome = await result.current.checkInPlayer(ADA_ID, "manual");

    expect(outcome.kind).toBe("checked_in");
    expect(confirmFn).toHaveBeenCalledWith({
      data: { tournament_id: TOURNAMENT_ID, registration_id: ADA_ID, method: "manual" },
    });
    await waitFor(() => expect(listCheckins).toHaveBeenCalledTimes(2));
  });

  it("previews a roster row through the shared validation server function", async () => {
    validateRegistrationFn.mockResolvedValue({ kind: "ready", player: { full_name: "Ada" } });
    const { result } = await mounted([row()]);

    const outcome = await result.current.previewRegistration(ADA_ID);

    expect(validateRegistrationFn).toHaveBeenCalledWith({
      data: { tournament_id: TOURNAMENT_ID, registration_id: ADA_ID },
    });
    expect(outcome.kind).toBe("ready");
  });

  it("reports a duplicate instead of a second check-in", async () => {
    confirmFn.mockResolvedValue({
      kind: "already_checked_in",
      player: { registration_id: ADA_ID, full_name: "Ada Lovelace" },
      attendance: {
        checked_in_at: "2026-03-01T08:00:00Z",
        checked_in_by_self: false,
        method: "qr",
      },
    });
    const { result } = await mounted([row({ checked_in: true, method: "qr" })]);

    const outcome = await result.current.checkInPlayer(ADA_ID, "manual");
    expect(outcome.kind).toBe("already_checked_in");
  });
});

describe("live search", () => {
  it("debounces keystrokes before filtering the roster", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = await mounted([
        row(),
        row({ registration_id: BOB_ID, full_name: "Bobby Fischer", parent_name: null }),
      ]);

      const fetchesBefore = listCheckins.mock.calls.length;
      act(() => result.current.setSearchInput("fischer"));
      expect(result.current.searchInput).toBe("fischer");
      expect(result.current.visibleRows).toHaveLength(2);

      await act(async () => {
        vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
      });

      await waitFor(() => expect(result.current.visibleRows).toHaveLength(1));
      expect(result.current.visibleRows[0]!.full_name).toBe("Bobby Fischer");
      // Search is a client-side derivation: no extra fetch per keystroke.
      expect(listCheckins.mock.calls.length).toBe(fetchesBefore);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("selection state", () => {
  it("selects only eligible rows and clears them again", async () => {
    const { result } = await mounted([
      row(),
      row({ registration_id: BOB_ID, full_name: "Bobby Fischer", checked_in: true }),
    ]);

    expect(result.current.selectableVisibleIds).toEqual([ADA_ID]);

    act(() => result.current.toggleAllVisible());
    expect([...result.current.selectedIds]).toEqual([ADA_ID]);

    act(() => result.current.toggleSelected(ADA_ID));
    expect(result.current.selectedIds.size).toBe(0);

    act(() => result.current.toggleSelected(ADA_ID));
    act(() => result.current.clearSelection());
    expect(result.current.selectedIds.size).toBe(0);
  });
});

describe("empty states", () => {
  it("distinguishes no registrations from nobody confirmed", async () => {
    const empty = await mounted([]);
    expect(empty.result.current.isEmpty).toBe(true);
    expect(empty.result.current.hasNoConfirmed).toBe(false);

    const unconfirmed = await mounted([row({ status: "pending" as RegistrationStatus })]);
    expect(unconfirmed.result.current.isEmpty).toBe(false);
    expect(unconfirmed.result.current.hasNoConfirmed).toBe(true);
  });
});
