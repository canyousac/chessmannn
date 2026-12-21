// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TournamentPlayersPanel } from "@/components/tournaments/TournamentPlayersPanel";

vi.mock("@tanstack/react-start", () => ({ useServerFn: () => async () => [] }));
vi.mock("@/services/round/rounds.functions", () => ({ listRounds: vi.fn() }));
vi.mock("@/services/player/playerDetailsExport.functions", () => ({
  getPlayerDetailsExport: vi.fn(),
}));
vi.mock("@/services/player/players.functions", () => ({
  updatePlayer: vi.fn(),
  setPlayerArchived: vi.fn(),
  deletePlayer: vi.fn(),
}));
vi.mock("@/services/club/clubs.functions", () => ({ listClubOptions: vi.fn() }));
vi.mock("@/services/tournament/enrollment.functions", () => ({
  withdrawPlayer: vi.fn(),
  reinstatePlayer: vi.fn(),
}));
vi.mock("@/services/tournament/playerFields.functions", () => ({
  getTournamentPlayerFields: vi.fn(),
}));
vi.mock("@/hooks/useTournamentCheckIn", () => ({
  useTournamentCheckIn: () => ({
    rows: [],
    selectedIds: new Set(),
    clearSelection: vi.fn(),
    bulkPlan: { eligible: [] },
  }),
}));
vi.mock("@/components/players/PlayerFormDialog", () => ({ PlayerFormDialog: () => null }));
vi.mock("@/components/clubs/SelectedPlayersClubMenu", () => ({
  SelectedPlayersClubMenu: ({
    renderActions,
  }: {
    renderActions: (actions: {
      onAddToClub: () => void;
      onCreateClub: () => void;
      disabled: boolean;
    }) => React.ReactNode;
  }) => renderActions({ onAddToClub: vi.fn(), onCreateClub: vi.fn(), disabled: false }),
}));
vi.mock("@/components/checkin/CheckInBulkDialog", () => ({ CheckInBulkDialog: () => null }));
vi.mock("@/components/checkin/CheckInManualDialog", () => ({ CheckInManualDialog: () => null }));
vi.mock("@/components/checkin/CheckInScannerDialog", () => ({ CheckInScannerDialog: () => null }));
vi.mock("@/components/common/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

afterEach(cleanup);

function renderPanel(props: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TournamentPlayersPanel
        tournamentId="tournament-1"
        enrollments={["Anjali", "Bhavesh"].map((name, i) => ({
          id: `enrollment-${i}`,
          tournament_id: "tournament-1",
          player_id: `player-${i}`,
          seed: i + 1,
          is_active: true,
          withdrawn_round: null,
          has_received_bye: false,
          num_black_games: 0,
          registration_number: null,
          player: {
            id: `player-${i}`,
            name,
            rating: 1500,
            federation: null,
            club_id: null,
            club_name: null,
            player_type: "generic",
            external_id: null,
            gender: null,
            dob: null,
            phone: null,
            email: null,
            archived_at: null,
          },
        }))}
        onRemove={vi.fn()}
        onRosterChanged={vi.fn()}
        {...props}
      />
    </QueryClientProvider>,
  );
}

describe("Arbiter with the Players permission", () => {
  it("can multi-select players", () => {
    renderPanel({ readOnly: true, canEditPlayers: true });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all players" }));
    expect(screen.getByText("2 selected")).toBeDefined();
  });

  it("view-only roster without the permission has no selection", () => {
    renderPanel({ readOnly: true });
    expect(screen.queryByRole("checkbox", { name: "Select all players" })).toBeNull();
  });
});

describe("tournament player card selection", () => {
  it("selects multiple cards and clears them from the floating action bar", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TournamentPlayersPanel
          tournamentId="tournament-1"
          enrollments={["Anjali", "Bhavesh"].map((name, i) => ({
            id: `enrollment-${i}`,
            tournament_id: "tournament-1",
            player_id: `player-${i}`,
            seed: i + 1,
            is_active: true,
            withdrawn_round: null,
            has_received_bye: false,
            num_black_games: 0,
            registration_number: null,
            player: {
              id: `player-${i}`,
              name,
              rating: 1500,
              federation: null,
              club_id: null,
              club_name: null,
              player_type: "generic",
              external_id: null,
              gender: null,
              dob: null,
              phone: null,
              email: null,
              archived_at: null,
            },
          }))}
          onRemove={vi.fn()}
          onRosterChanged={vi.fn()}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("Anjali"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Bhavesh" }));
    expect(screen.getByText("2 selected")).toBeDefined();
    expect(
      screen.getByRole("checkbox", { name: "Select Anjali" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByRole("region", { name: "Bulk actions" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all players" }));
    expect(screen.getByText("2 selected")).toBeDefined();
  });
});
