// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoundDetail } from "@/services/round/rounds.mappers";
import type { Tournament } from "@/services/tournament/tournaments.functions";

const state = vi.hoisted(() => ({
  rounds: [] as unknown[],
  startAt: null as string | null,
  publish: vi.fn(),
  start: vi.fn(),
  cancel: vi.fn(),
  unpublish: vi.fn(),
  complete: vi.fn(),
  list: vi.fn(),
  schedule: vi.fn(),
  result: vi.fn(),
  reconcileCompletion: vi.fn(),
  reconcileStart: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/services/round/rounds.functions", () => ({
  listRounds: state.list,
  publishRound: state.publish,
  startRound: state.start,
  unpublishRound: state.unpublish,
  completeRound: state.complete,
  generateRound: vi.fn(),
  savePairings: vi.fn(),
  recordResult: state.result,
  deleteRound: vi.fn(),
  unlockResults: vi.fn(),
  getRoundEligibility: async () => ({ uses_check_in: false }),
}));
vi.mock("@/services/round/auto-start.functions", () => ({
  reconcileRoundAutoStart: state.reconcileStart,
  cancelRoundAutoStart: state.cancel,
  scheduleRoundStart: state.schedule,
}));
vi.mock("@/services/round/auto-completion.functions", () => ({
  reconcileRoundAutoCompletion: state.reconcileCompletion,
  cancelRoundAutoCompletion: vi.fn(),
}));
vi.mock("@/components/rounds/PairingsTable", () => ({
  PairingsTable: ({ onResultChange }: { onResultChange: (id: string, code: string) => void }) => (
    <button onClick={() => onResultChange("board1", "1-0")}>Save board result</button>
  ),
}));
vi.mock("@/components/rounds/PairingEditorDialog", () => ({ PairingEditorDialog: () => null }));
import { RoundsPanel } from "@/components/rounds/RoundsPanel";

afterEach(() => {
  cleanup();
  state.startAt = null;
  vi.clearAllMocks();
});
function show(phase: RoundDetail["phase"], resulted = false) {
  state.list.mockImplementation(async () => state.rounds);
  state.reconcileStart.mockImplementation(async () => ({
    server_now: new Date().toISOString(),
    started: 0,
    pending: state.startAt
      ? [{ round_id: "r3", round_number: 3, auto_start_at: state.startAt }]
      : [],
  }));
  state.reconcileCompletion.mockImplementation(async () => ({
    server_now: new Date().toISOString(),
    pending: [],
    completed: 0,
  }));
  state.rounds = [
    {
      id: "r3",
      round_number: 3,
      phase,
      pairings: [{ id: "board1", is_bye: false, result: resulted ? { result_code: "1-0" } : null }],
    },
  ];
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RoundsPanel
        tournament={{ id: "t1", slug: "test", num_rounds: 5 } as Tournament}
        enrollments={[]}
      />
    </QueryClientProvider>,
  );
}
async function overflow() {
  const button = await screen.findByRole("button", { name: "More actions for round 3" });
  fireEvent.pointerDown(button, { button: 0, ctrlKey: false, pointerType: "mouse" });
}

describe("Rounds panel preserves lifecycle operations", () => {
  it("shows the saved start deadline without waiting for reconciliation", async () => {
    show("published");
    fireEvent.click(await screen.findByRole("button", { name: /Schedule start/ }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(state.reconcileStart).toHaveBeenCalled());
    state.reconcileStart.mockImplementation(() => new Promise(() => {}));
    state.schedule.mockResolvedValue({
      auto_start_at: new Date(Date.now() + 300000).toISOString(),
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Schedule start" }));
    await waitFor(() =>
      expect(state.schedule).toHaveBeenCalledWith({ data: { round_id: "r3", minutes: 5 } }),
    );
    expect(await screen.findByRole("button", { name: "Edit timer" })).toBeTruthy();
  });
  it("refreshes completion immediately after saving a result even while round reads are slow", async () => {
    show("in_progress");
    await screen.findByRole("button", { name: "Complete round" });
    await waitFor(() => expect(state.reconcileCompletion).toHaveBeenCalled());
    state.list.mockImplementation(() => new Promise(() => {}));
    state.reconcileCompletion.mockClear();
    state.result.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "Save board result" }));
    await waitFor(() =>
      expect(state.result).toHaveBeenCalledWith({
        data: { pairing_id: "board1", result_code: "1-0" },
      }),
    );
    await waitFor(() => expect(state.reconcileCompletion).toHaveBeenCalled());
  });
  it("publishes a generated round through the existing operation", async () => {
    show("generated");
    fireEvent.click(await screen.findByRole("button", { name: "Publish", exact: true }));
    await waitFor(() => expect(state.publish).toHaveBeenCalledWith({ data: { round_id: "r3" } }));
  });
  it("starts a published round through the existing operation", async () => {
    show("published");
    fireEvent.click(await screen.findByRole("button", { name: "Start round", exact: true }));
    await waitFor(() => expect(state.start).toHaveBeenCalledWith({ data: { round_id: "r3" } }));
  });
  it("cancels a saved timer through the existing operation", async () => {
    state.startAt = new Date(Date.now() + 300000).toISOString();
    show("published");
    await overflow();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Cancel timer" }));
    await waitFor(() => expect(state.cancel).toHaveBeenCalledWith({ data: { round_id: "r3" } }));
  });
  it("undoes publishing through the existing operation", async () => {
    show("published");
    await overflow();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Undo publish" }));
    await waitFor(() => expect(state.unpublish).toHaveBeenCalledWith({ data: { round_id: "r3" } }));
  });
  it("cannot complete a round with missing playable results", async () => {
    show("in_progress");
    fireEvent.click(await screen.findByRole("button", { name: "Complete round" }));
    expect(state.complete).not.toHaveBeenCalled();
  });
  it("completes a fully resulted round through the existing operation", async () => {
    show("in_progress", true);
    fireEvent.click(await screen.findByRole("button", { name: "Complete round" }));
    await waitFor(() => expect(state.complete).toHaveBeenCalledWith({ data: { round_id: "r3" } }));
  });
  it("hides the header reschedule button while the countdown offers its own edit", async () => {
    state.startAt = new Date(Date.now() + 300000).toISOString();
    show("published");
    expect(await screen.findByRole("button", { name: "Edit timer" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Change start time|Change time/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Schedule start" })).toBeNull();
  });
  it("keeps the header scheduling button when no timer is saved", async () => {
    show("published");
    fireEvent.click(await screen.findByRole("button", { name: /Schedule start/ }));
    expect(screen.queryByRole("button", { name: "Edit timer" })).toBeNull();
  });
});
