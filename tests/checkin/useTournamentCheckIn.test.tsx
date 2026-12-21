// @vitest-environment jsdom
// Phase 6.0 Sprint 2 — the check-in hook refreshes the dashboard after a scan.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

const TOURNAMENT_ID = "11111111-1111-4111-8111-111111111111";
const REGISTRATION_ID = "33333333-3333-4333-8333-333333333333";

const listCheckins = vi.fn();
const confirmFn = vi.fn();

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/services/checkin/checkin.functions", () => ({
  listTournamentCheckins: (...args: unknown[]) => listCheckins(...args),
  validateCheckInScan: vi.fn(),
  validateCheckInRegistration: vi.fn(),
  confirmCheckIn: (...args: unknown[]) => confirmFn(...args),
  bulkCheckIn: vi.fn(),
  undoTournamentCheckIn: vi.fn(),
}));

const { useTournamentCheckIn } = await import("@/hooks/useTournamentCheckIn");

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("useTournamentCheckIn check-in", () => {
  it("refetches attendance after a successful check-in", async () => {
    listCheckins.mockResolvedValue([]);
    confirmFn.mockResolvedValue({
      kind: "already_checked_in",
      player: { registration_id: REGISTRATION_ID, full_name: "Ada Lovelace" },
      attendance: { checked_in_at: "2026-03-01T08:00:00Z", checked_in_by_self: true, method: "qr" },
    });

    const { result } = renderHook(() => useTournamentCheckIn(TOURNAMENT_ID), { wrapper });
    await waitFor(() => expect(listCheckins).toHaveBeenCalledTimes(1));

    const outcome = await result.current.checkInPlayer(REGISTRATION_ID);

    expect(outcome.kind).toBe("already_checked_in");
    expect(confirmFn).toHaveBeenCalledWith({
      data: { tournament_id: TOURNAMENT_ID, registration_id: REGISTRATION_ID, method: "qr" },
    });
    await waitFor(() => expect(listCheckins).toHaveBeenCalledTimes(2));
  });

  it("surfaces a network failure instead of throwing", async () => {
    listCheckins.mockResolvedValue([]);
    confirmFn.mockRejectedValue(new Error("offline"));

    const { result } = renderHook(() => useTournamentCheckIn(TOURNAMENT_ID), { wrapper });
    await waitFor(() => expect(listCheckins).toHaveBeenCalled());

    const outcome = await result.current.checkInPlayer(REGISTRATION_ID);
    expect(outcome).toMatchObject({ kind: "error", reason: "network" });
  });
});
