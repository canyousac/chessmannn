// @vitest-environment jsdom
// UI flow for Withdraw player with mocked server calls (no database writes).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EnrolledPlayer } from "@/services/tournament/enrollment.functions";
import type { AttendanceRow } from "@/lib/checkin/attendance";

const withdrawPlayer = vi.fn();
const reinstatePlayer = vi.fn();
const checkInPlayer = vi.fn();
const undoCheckIn = vi.fn();
let attendanceRows: AttendanceRow[] = [];
let checkInBusy = false;
let bulkBusy = false;
const listRounds = vi.fn(async () => [] as unknown[]);
vi.mock("@/services/round/rounds.functions", () => ({ listRounds: () => listRounds() }));
vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => (typeof fn === "function" ? fn : async () => []),
}));
vi.mock("@/services/tournament/enrollment.functions", () => ({
  withdrawPlayer: (...a: unknown[]) => withdrawPlayer(...a),
  reinstatePlayer: (...a: unknown[]) => reinstatePlayer(...a),
}));
vi.mock("@/services/player/playerDetailsExport.functions", () => ({
  getPlayerDetailsExport: vi.fn(),
}));
vi.mock("@/services/player/players.functions", () => ({
  updatePlayer: vi.fn(),
  setPlayerArchived: vi.fn(),
  deletePlayer: vi.fn(),
}));
vi.mock("@/services/club/clubs.functions", () => ({ listClubOptions: async () => [] }));
vi.mock("@/services/tournament/playerFields.functions", () => ({
  getTournamentPlayerFields: async () => null,
}));
vi.mock("@/hooks/useTournamentCheckIn", () => ({
  useTournamentCheckIn: () => ({
    rows: attendanceRows,
    checkInPlayer,
    undoCheckIn,
    isCheckingIn: checkInBusy,
    isUndoing: checkInBusy,
    isBulkCheckingIn: bulkBusy,
    selectedIds: new Set(),
    clearSelection: vi.fn(),
    bulkPlan: { eligible: [] },
  }),
}));
vi.mock("@/components/players/PlayerFormDialog", () => ({ PlayerFormDialog: () => null }));
vi.mock("@/components/clubs/SelectedPlayersClubMenu", () => ({
  SelectedPlayersClubMenu: () => null,
}));
vi.mock("@/components/checkin/CheckInBulkDialog", () => ({ CheckInBulkDialog: () => null }));
vi.mock("@/components/checkin/CheckInManualDialog", () => ({ CheckInManualDialog: () => null }));
vi.mock("@/components/checkin/CheckInScannerDialog", () => ({ CheckInScannerDialog: () => null }));

import { TournamentPlayersPanel } from "@/components/tournaments/TournamentPlayersPanel";

afterEach(() => {
  cleanup();
  withdrawPlayer.mockReset();
  listRounds.mockReset().mockResolvedValue([]);
  attendanceRows = [];
  checkInBusy = false;
  bulkBusy = false;
  checkInPlayer.mockReset();
  undoCheckIn.mockReset();
});

function enrollment(over: Partial<EnrolledPlayer> = {}): EnrolledPlayer {
  return {
    id: "enr-1",
    tournament_id: "t1",
    player_id: "p1",
    seed: 1,
    is_active: true,
    withdrawn_round: null,
    has_received_bye: false,
    num_black_games: 0,
    registration_number: null,
    player: {
      id: "p1",
      name: "Anjali",
      rating: 1500,
      federation: null,
      club_id: null,
      club_name: null,
      player_type: "generic",
      external_id: null,
      avatar_slug: null,
      gender: null,
      dob: null,
      phone: null,
      email: null,
      archived_at: null,
    },
    ...over,
  } as EnrolledPlayer;
}

function renderPanel(e: EnrolledPlayer, props: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TournamentPlayersPanel
        tournamentId="t1"
        enrollments={[e]}
        onRemove={vi.fn()}
        onRosterChanged={vi.fn()}
        {...props}
      />
    </QueryClientProvider>,
  );
}

async function openWithdraw() {
  const trigger = screen.getAllByRole("button", { name: "Actions for Anjali" })[0];
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Withdraw…" }));
  return screen.findByRole("dialog");
}

describe("Withdraw player UI", () => {
  it("confirms, explains history is kept, and calls the server once", async () => {
    withdrawPlayer.mockResolvedValue({ kind: "withdraw", effectiveRound: 2, correction: null });
    renderPanel(enrollment());
    const dialog = await openWithdraw();
    expect(dialog.textContent).toMatch(/won't be paired again/);
    expect(dialog.textContent).toMatch(/not a deletion/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Withdraw", exact: true }));
    await waitFor(() => expect(withdrawPlayer).toHaveBeenCalledTimes(1));
    expect(withdrawPlayer.mock.calls[0][0]).toEqual({
      data: { id: "enr-1", acknowledge_paired_round: false },
    });
  });

  it("shows the paired-round warning and only then sends acknowledgement", async () => {
    withdrawPlayer
      .mockResolvedValueOnce({
        kind: "needs_acknowledgement",
        affectedRound: 3,
        correction: "record_result",
      })
      .mockResolvedValueOnce({
        kind: "withdraw",
        effectiveRound: 3,
        correction: "record_result",
        affectedRound: 3,
      });
    renderPanel(enrollment());
    const dialog = await openWithdraw();
    fireEvent.click(within(dialog).getByRole("button", { name: "Withdraw", exact: true }));
    const anyway = await screen.findByRole("button", { name: "Withdraw anyway" });
    expect(screen.getByRole("dialog").textContent).toMatch(/Round 3 is published/);
    fireEvent.click(anyway);
    await waitFor(() => expect(withdrawPlayer).toHaveBeenCalledTimes(2));
    expect(withdrawPlayer.mock.calls[1][0].data.acknowledge_paired_round).toBe(true);
  });

  it("shows withdrawn status and offers Reinstate instead of Withdraw", async () => {
    renderPanel(enrollment({ is_active: false, withdrawn_round: 4 }));
    expect(screen.getAllByText(/Withdrawn from round 4/).length).toBeGreaterThan(0);
    const trigger = screen.getAllByRole("button", { name: "Actions for Anjali" })[0];
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("menuitem", { name: "Reinstate" })).toBeDefined();
    expect(screen.queryByRole("menuitem", { name: "Withdraw…" })).toBeNull();
  });

  it("refuses to expose removal while tournament history is unknown", async () => {
    listRounds.mockImplementation(() => new Promise(() => {}));
    renderPanel(enrollment());
    fireEvent.pointerDown(screen.getByRole("button", { name: "Actions for Anjali" }), {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
    await screen.findByRole("menuitem", { name: "Edit player" });
    expect(screen.queryByRole("menuitem", { name: "Remove" })).toBeNull();
  });

  it("keeps paired players out of the removal path", async () => {
    listRounds.mockResolvedValue([
      { bye_player_id: null, pairings: [{ white_player_id: "p1", black_player_id: "p2" }] },
    ]);
    renderPanel(enrollment());
    await waitFor(() => expect(listRounds).toHaveBeenCalled());
    fireEvent.pointerDown(screen.getByRole("button", { name: "Actions for Anjali" }), {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
    await screen.findByRole("menuitem", { name: "Withdraw…" });
    expect(screen.queryByRole("menuitem", { name: "Remove" })).toBeNull();
  });

  it("allows tournament-only removal when the authoritative history read is empty", async () => {
    renderPanel(enrollment());
    fireEvent.pointerDown(screen.getByRole("button", { name: "Actions for Anjali" }), {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
    expect(await screen.findByRole("menuitem", { name: "Remove" })).toBeDefined();
  });
});

describe("separate attendance controls", () => {
  function attendance(checkedIn: boolean): AttendanceRow {
    return {
      registration_id: "reg-1",
      player_id: "p1",
      full_name: "Anjali",
      registration_number: null,
      email: null,
      parent_name: null,
      phone: null,
      fide_id: null,
      rating: null,
      section: null,
      category: null,
      status: "approved",
      payment_status: null,
      checked_in: checkedIn,
      checked_in_at: null,
      checked_in_by: null,
      method: null,
    };
  }

  it("checks in through the existing authorized operation without selecting the row", async () => {
    attendanceRows = [attendance(false)];
    checkInPlayer.mockResolvedValue({ kind: "ready" });
    renderPanel(enrollment(), { checkInEnabled: true });
    fireEvent.click(screen.getByRole("button", { name: "Anjali: Not here. Check in" }));
    await waitFor(() => expect(checkInPlayer).toHaveBeenCalledWith("reg-1", "manual"));
    expect(
      screen.getByRole("checkbox", { name: "Select Anjali" }).getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("marks a present player absent through the existing undo operation", async () => {
    attendanceRows = [attendance(true)];
    undoCheckIn.mockResolvedValue({ kind: "undone" });
    renderPanel(enrollment(), { checkInEnabled: true });
    fireEvent.click(screen.getByRole("button", { name: "Anjali: Ready. Mark not here" }));
    await waitFor(() => expect(undoCheckIn).toHaveBeenCalledWith("reg-1"));
  });

  it.each([true, false])(
    "only locks the pending player when initial attendance is %s",
    async (present) => {
      attendanceRows = [
        attendance(present),
        { ...attendance(present), registration_id: "reg-2", player_id: "p2", full_name: "Kavya" },
      ];
      checkInBusy = true;
      const pending = new Map<string, (value: unknown) => void>();
      const operation = present ? undoCheckIn : checkInPlayer;
      operation.mockImplementation(
        (id: string) => new Promise((resolve) => pending.set(id, resolve)),
      );
      const first = enrollment();
      const second = enrollment({
        id: "enr-2",
        player_id: "p2",
        player: { ...first.player, id: "p2", name: "Kavya" },
      });
      renderPanel(first, { checkInEnabled: true, enrollments: [first, second] });
      const anjali = screen.getByRole("button", {
        name: /Anjali: (Ready|Not here)/,
      }) as HTMLButtonElement;
      const kavya = screen.getByRole("button", {
        name: /Kavya: (Ready|Not here)/,
      }) as HTMLButtonElement;
      fireEvent.click(anjali);
      expect(anjali.disabled).toBe(true);
      expect(kavya.disabled).toBe(false);
      fireEvent.click(anjali);
      expect(operation).toHaveBeenCalledTimes(1);
      fireEvent.click(kavya);
      expect(operation.mock.calls.map(([id]) => id)).toEqual(["reg-1", "reg-2"]);
      expect(kavya.disabled).toBe(true);
      pending.get("reg-1")?.({ kind: present ? "undone" : "ready" });
      await waitFor(() => expect(anjali.disabled).toBe(false));
      expect(kavya.disabled).toBe(true);
      pending.get("reg-2")?.({ kind: "error", message: "Please try again" });
      await waitFor(() => expect(kavya.disabled).toBe(false));
    },
  );

  it("keeps individual attendance locked during a bulk update", () => {
    attendanceRows = [attendance(false)];
    bulkBusy = true;
    renderPanel(enrollment(), { checkInEnabled: true });
    const button = screen.getByRole("button", {
      name: "Anjali: Not here. Check in",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(checkInPlayer).not.toHaveBeenCalled();
  });

  it("cannot change attendance for withdrawn players", () => {
    attendanceRows = [attendance(true)];
    renderPanel(enrollment({ is_active: false, withdrawn_round: 4 }), { checkInEnabled: true });
    expect(screen.queryByRole("button", { name: /Anjali: Ready/ })).toBeNull();
    expect(checkInPlayer).not.toHaveBeenCalled();
    expect(undoCheckIn).not.toHaveBeenCalled();
  });

  it.each(["completed", "archived"])("cannot change attendance in a %s tournament", (status) => {
    attendanceRows = [attendance(true)];
    renderPanel(enrollment(), { checkInEnabled: true, tournamentStatus: status });
    expect(screen.queryByRole("button", { name: /Anjali: Ready/ })).toBeNull();
  });

  it("cannot change attendance without independent check-in permission", () => {
    attendanceRows = [attendance(true)];
    renderPanel(enrollment(), { checkInEnabled: false });
    expect(screen.queryByRole("button", { name: /Anjali: Ready/ })).toBeNull();
  });
});
