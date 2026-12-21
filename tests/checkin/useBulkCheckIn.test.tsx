// @vitest-environment jsdom
// Phase 6.0 Sprint 4 — bulk check-in, undo and summary refresh through the hook.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AttendanceRow } from "@/lib/checkin/attendance";
import type { RegistrationStatus } from "@/services/registration/registration.types";

const TOURNAMENT_ID = "11111111-1111-4111-8111-111111111111";
const ADA_ID = "33333333-3333-4333-8333-333333333333";
const BOB_ID = "44444444-4444-4444-8444-444444444444";
const CARL_ID = "55555555-5555-4555-8555-555555555555";

const listCheckins = vi.fn();
const bulkFn = vi.fn();
const undoFn = vi.fn();

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/services/checkin/checkin.functions", () => ({
  listTournamentCheckins: (...args: unknown[]) => listCheckins(...args),
  validateCheckInScan: vi.fn(),
  validateCheckInRegistration: vi.fn(),
  confirmCheckIn: vi.fn(),
  bulkCheckIn: (...args: unknown[]) => bulkFn(...args),
  undoTournamentCheckIn: (...args: unknown[]) => undoFn(...args),
}));

const { useTournamentCheckIn } = await import("@/hooks/useTournamentCheckIn");

function row(overrides: Partial<AttendanceRow> = {}): AttendanceRow {
  return {
    registration_id: ADA_ID,
    full_name: "Ada Lovelace",
    registration_number: "CM-0001",
    email: null,
    parent_name: null,
    phone: null,
    fide_id: null,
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

beforeEach(() => {
  listCheckins.mockReset();
  bulkFn.mockReset();
  undoFn.mockReset();
});

describe("bulk check-in", () => {
  it("checks in every selected eligible player in one request", async () => {
    bulkFn.mockResolvedValue([
      {
        registration_id: ADA_ID,
        full_name: "Ada",
        status: "checked_in",
        reason: null,
        method: "manual",
      },
      {
        registration_id: BOB_ID,
        full_name: "Bob",
        status: "checked_in",
        reason: null,
        method: "manual",
      },
    ]);
    const { result } = await mounted([
      row(),
      row({ registration_id: BOB_ID, full_name: "Bobby Fischer" }),
    ]);

    act(() => result.current.toggleAllVisible());
    expect(result.current.bulkPlan.eligible).toHaveLength(2);

    let summary!: Awaited<ReturnType<typeof result.current.runBulkCheckIn>>;
    await act(async () => {
      summary = await result.current.runBulkCheckIn();
    });

    expect(bulkFn).toHaveBeenCalledTimes(1);
    expect(bulkFn).toHaveBeenCalledWith({
      data: {
        tournament_id: TOURNAMENT_ID,
        registration_ids: [ADA_ID, BOB_ID],
        method: "manual",
      },
    });
    expect(summary.checkedIn).toBe(2);
    // Selection resets and the roster is refetched exactly once for the batch.
    await waitFor(() => expect(result.current.selectedIds.size).toBe(0));
    await waitFor(() => expect(listCheckins).toHaveBeenCalledTimes(2));
  });

  it("reports partial success without aborting", async () => {
    bulkFn.mockResolvedValue([
      {
        registration_id: ADA_ID,
        full_name: "Ada",
        status: "checked_in",
        reason: null,
        method: "manual",
      },
      {
        registration_id: BOB_ID,
        full_name: "Bob",
        status: "already_checked_in",
        reason: "already_checked_in",
        method: "qr",
      },
      {
        registration_id: CARL_ID,
        full_name: "Carl",
        status: "skipped",
        reason: "payment_pending",
        method: null,
      },
    ]);
    const { result } = await mounted([row(), row({ registration_id: BOB_ID })]);

    act(() => result.current.toggleAllVisible());
    let summary!: Awaited<ReturnType<typeof result.current.runBulkCheckIn>>;
    await act(async () => {
      summary = await result.current.runBulkCheckIn();
    });

    expect(summary).toMatchObject({ checkedIn: 1, alreadyCheckedIn: 1, skipped: 1 });
    expect(result.current.bulkResults).toHaveLength(3);
  });

  it("never selects ineligible players, so duplicates are planned as skips", async () => {
    const { result } = await mounted([
      row(),
      row({ registration_id: BOB_ID, checked_in: true, method: "qr" }),
    ]);

    act(() => result.current.toggleAllVisible());
    expect(result.current.selectableVisibleIds).toEqual([ADA_ID]);
    expect(result.current.bulkPlan.selected).toEqual([ADA_ID]);
    expect(result.current.bulkPlan.skipped).toEqual([]);
  });

  it("does not call the server when nothing eligible is selected", async () => {
    const { result } = await mounted([row({ checked_in: true, method: "qr" })]);

    let summary!: Awaited<ReturnType<typeof result.current.runBulkCheckIn>>;
    await act(async () => {
      summary = await result.current.runBulkCheckIn();
    });

    expect(bulkFn).not.toHaveBeenCalled();
    expect(summary.requested).toBe(0);
  });

  it("updates the attendance summary after the roster refetch", async () => {
    listCheckins
      .mockResolvedValueOnce([row(), row({ registration_id: BOB_ID })])
      .mockResolvedValue([
        row({ checked_in: true, checked_in_at: "2026-03-01T08:00:00.000Z", method: "manual" }),
        row({
          registration_id: BOB_ID,
          checked_in: true,
          checked_in_at: "2026-03-01T08:00:01.000Z",
          method: "manual",
        }),
      ]);
    bulkFn.mockResolvedValue([
      {
        registration_id: ADA_ID,
        full_name: "Ada",
        status: "checked_in",
        reason: null,
        method: "manual",
      },
      {
        registration_id: BOB_ID,
        full_name: "Bob",
        status: "checked_in",
        reason: null,
        method: "manual",
      },
    ]);

    const rendered = renderHook(() => useTournamentCheckIn(TOURNAMENT_ID), { wrapper });
    await waitFor(() => expect(rendered.result.current.rows).toHaveLength(2));
    expect(rendered.result.current.summary.checkedIn).toBe(0);

    act(() => rendered.result.current.toggleAllVisible());
    await act(async () => {
      await rendered.result.current.runBulkCheckIn();
    });

    await waitFor(() => expect(rendered.result.current.summary.checkedIn).toBe(2));
    expect(rendered.result.current.summary.attendancePercent).toBe(100);
  });
});

describe("undo check-in", () => {
  it("reverses attendance and refreshes the roster", async () => {
    undoFn.mockResolvedValue({
      kind: "undone",
      player: { registration_id: ADA_ID, full_name: "Ada Lovelace" },
      undone_at: "2026-03-01T10:00:00.000Z",
    });
    const { result } = await mounted([
      row({ checked_in: true, checked_in_at: "2026-03-01T08:00:00.000Z", method: "qr" }),
    ]);

    let outcome!: Awaited<ReturnType<typeof result.current.undoCheckIn>>;
    await act(async () => {
      outcome = await result.current.undoCheckIn(ADA_ID);
    });

    expect(outcome.kind).toBe("undone");
    expect(undoFn).toHaveBeenCalledWith({
      data: { tournament_id: TOURNAMENT_ID, registration_id: ADA_ID },
    });
    await waitFor(() => expect(listCheckins).toHaveBeenCalledTimes(2));
  });

  it("surfaces a network failure as an error outcome", async () => {
    undoFn.mockRejectedValue(new Error("offline"));
    const { result } = await mounted([row({ checked_in: true })]);

    let outcome!: Awaited<ReturnType<typeof result.current.undoCheckIn>>;
    await act(async () => {
      outcome = await result.current.undoCheckIn(ADA_ID);
    });

    expect(outcome.kind).toBe("error");
  });
});

describe("audit timeline", () => {
  it("records bulk batches and undos alongside persisted check-ins", async () => {
    bulkFn.mockResolvedValue([
      {
        registration_id: ADA_ID,
        full_name: "Ada",
        status: "checked_in",
        reason: null,
        method: "manual",
      },
    ]);
    undoFn.mockResolvedValue({
      kind: "undone",
      player: { registration_id: ADA_ID, full_name: "Ada Lovelace" },
      undone_at: new Date(Date.now() + 60_000).toISOString(),
    });

    const { result } = await mounted([
      row(),
      row({
        registration_id: BOB_ID,
        full_name: "Bobby Fischer",
        checked_in: true,
        checked_in_at: "2026-01-01T08:00:00.000Z",
        method: "qr",
      }),
    ]);

    expect(result.current.timeline.map((e) => e.kind)).toEqual(["check_in"]);

    act(() => result.current.toggleSelected(ADA_ID));
    await act(async () => {
      await result.current.runBulkCheckIn();
    });
    await act(async () => {
      await result.current.undoCheckIn(ADA_ID);
    });

    const kinds = result.current.timeline.map((e) => e.kind);
    expect(kinds[0]).toBe("undo");
    expect(kinds).toContain("bulk_check_in");
    expect(kinds).toContain("check_in");
  });
});
