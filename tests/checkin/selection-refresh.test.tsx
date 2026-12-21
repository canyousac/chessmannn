// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttendanceRow } from "@/lib/checkin/attendance";
import { pruneSelection } from "@/lib/checkin/attendance";

const list = vi.fn();
const confirm = vi.fn();
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/services/checkin/checkin.functions", () => ({
  listTournamentCheckins: (...args: unknown[]) => list(...args),
  confirmCheckIn: (...args: unknown[]) => confirm(...args),
  validateCheckInScan: vi.fn(),
  validateCheckInRegistration: vi.fn(),
  bulkCheckIn: vi.fn(),
  undoTournamentCheckIn: vi.fn(),
}));
const { checkInQueryKey, useTournamentCheckIn } = await import("@/hooks/useTournamentCheckIn");

function row(id: string, patch: Partial<AttendanceRow> = {}): AttendanceRow {
  return {
    registration_id: id,
    player_id: `player-${id}`,
    full_name: id,
    registration_number: null,
    email: null,
    parent_name: null,
    phone: null,
    fide_id: null,
    rating: null,
    section: null,
    category: null,
    status: "approved",
    payment_status: "approved",
    checked_in: false,
    checked_in_at: null,
    checked_in_by: null,
    method: null,
    ...patch,
  };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(checkInQueryKey("t1"), [row("A"), row("B")]);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useTournamentCheckIn("t1"), { wrapper });
  act(() => {
    hook.result.current.toggleSelected("A");
    hook.result.current.toggleSelected("B");
  });
  return { ...hook, client };
}

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue([row("A"), row("B")]);
});
afterEach(cleanup);

describe("check-in selection refresh", () => {
  it("drops checked-in, unconfirmed, unpaid, cancelled and missing IDs without mutating selection", () => {
    const selected = new Set(["A", "B", "C", "D", "E", "missing"]);
    const rows = [
      row("A"),
      row("B", { checked_in: true }),
      row("C", { status: "pending" }),
      row("D", { payment_status: "pending_verification" }),
      row("E", { status: "cancelled" }),
    ];
    expect([...pruneSelection(selected, rows)]).toEqual(["A"]);
    expect([...selected]).toEqual(["A", "B", "C", "D", "E", "missing"]);
  });

  it("removes only the player who becomes checked in when the full list refreshes", async () => {
    const { result, client } = setup();
    expect([...result.current.selectedIds]).toEqual(["A", "B"]);
    act(() =>
      client.setQueryData(checkInQueryKey("t1"), [row("A", { checked_in: true }), row("B")]),
    );
    await waitFor(() => expect([...result.current.selectedIds]).toEqual(["B"]));
    expect(result.current.bulkPlan.eligible.map((r) => r.registration_id)).toEqual(["B"]);
  });

  it("preserves multiple selections on unchanged refresh and removes only missing rows", async () => {
    const { result, client } = setup();
    act(() => client.setQueryData(checkInQueryKey("t1"), [row("B"), row("A", { rating: 1800 })]));
    expect([...result.current.selectedIds]).toEqual(["A", "B"]);
    act(() => client.setQueryData(checkInQueryKey("t1"), [row("B")]));
    await waitFor(() => expect([...result.current.selectedIds]).toEqual(["B"]));
  });

  it("preserves eligible hidden selections, but drops a hidden player who becomes checked in", async () => {
    const { result, client } = setup();
    act(() => result.current.setQuery({ search: "A" }));
    expect(result.current.visibleRows.map((r) => r.registration_id)).toEqual(["A"]);
    act(() => result.current.toggleAllVisible());
    expect([...result.current.selectedIds]).toEqual(["B"]);
    act(() => result.current.toggleAllVisible());
    expect([...result.current.selectedIds]).toEqual(["B", "A"]);
    act(() =>
      client.setQueryData(checkInQueryKey("t1"), [row("A"), row("B", { checked_in: true })]),
    );
    await waitFor(() => expect([...result.current.selectedIds]).toEqual(["A"]));
  });

  it.each(["checked_in", "already_checked_in"])(
    "reconciles selection after a %s response refetch",
    async (kind) => {
      const { result } = setup();
      list.mockResolvedValue([row("A", { checked_in: true }), row("B")]);
      confirm.mockResolvedValue({
        kind,
        player: { registration_id: "A", full_name: "A" },
        attendance: {
          checked_in_at: "2026-10-28T05:00:00Z",
          checked_in_by_self: true,
          method: "manual",
        },
      });
      await act(async () => {
        await result.current.checkInPlayer("A", "manual");
      });
      await waitFor(() => expect([...result.current.selectedIds]).toEqual(["B"]));
      expect(result.current.rows.find((r) => r.registration_id === "A")?.checked_in).toBe(true);
      expect(list).toHaveBeenCalledTimes(1);
    },
  );
});
