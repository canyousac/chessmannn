// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  fees: {} as Record<string, Record<string, unknown>>,
  load: vi.fn(),
  save: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/components/registration/builder/useEventTournaments", () => ({
  useEventTournaments: () => ({
    tournaments: [
      { id: "open", name: "Open", event_id: "event-1" },
      { id: "under-10", name: "Under 10", event_id: "event-1" },
    ],
    isLoading: false,
    error: null,
  }),
}));
vi.mock("@/services/payment/organizationPayment.functions", () => ({
  getTournamentPaymentSettings: state.load,
  saveTournamentPaymentSettings: state.save,
}));

import { EventTournamentFeesPanel } from "@/components/payment/settings/EventTournamentFeesPanel";

afterEach(cleanup);

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <EventTournamentFeesPanel eventId="event-1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.fees = {
    open: {
      id: "settings-open",
      organization_id: "org-1",
      tournament_id: "open",
      provider: "qr_upi",
      entry_fee: 700,
      currency: "INR",
      custom_instructions: "Keep this instruction",
      allow_free_registration: true,
      created_by: null,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    "under-10": {
      id: "settings-u10",
      organization_id: "org-1",
      tournament_id: "under-10",
      provider: "qr_upi",
      entry_fee: 600,
      currency: "INR",
      custom_instructions: null,
      allow_free_registration: false,
      created_by: null,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  };
  state.load.mockImplementation(({ data }: { data: { tournamentId: string } }) =>
    Promise.resolve(state.fees[data.tournamentId] ?? null),
  );
  state.save.mockImplementation(({ data }: { data: Record<string, unknown> }) => {
    const previous = state.fees[data.tournamentId as string] ?? {};
    const saved = {
      ...previous,
      entry_fee: data.entryFee,
      currency: data.currency,
      provider: data.provider,
      custom_instructions: data.customInstructions,
      allow_free_registration: data.allowFreeRegistration,
    };
    state.fees[data.tournamentId as string] = saved;
    return Promise.resolve(saved);
  });
});

afterEach(() => vi.clearAllMocks());

describe("event tournament fee settings", () => {
  it("lists each tournament and saves its fee and currency without changing other payment settings", async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByText("Open")).toBeTruthy();
    expect(screen.getByText("Under 10")).toBeTruthy();
    expect(screen.getByText(/700/)).toBeTruthy();
    expect(screen.getByText(/600/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Edit Open entry fee" }));
    const amount = screen.getByLabelText("Entry fee");
    await user.clear(amount);
    await user.type(amount, "800");
    await user.click(screen.getByRole("combobox", { name: "Currency" }));
    await user.click(screen.getByRole("option", { name: "USD" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(state.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tournamentId: "open",
          entryFee: 800,
          currency: "USD",
          provider: "qr_upi",
          customInstructions: "Keep this instruction",
          allowFreeRegistration: true,
        }),
      });
    });
    expect(await screen.findByText(/800/)).toBeTruthy();
    expect(screen.getByText("USD")).toBeTruthy();
    expect(state.fees["under-10"]?.entry_fee).toBe(600);
  });

  it("keeps the saved fee when an edit is canceled and rejects negative amounts", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Edit Open entry fee" }));
    const amount = screen.getByLabelText("Entry fee");
    await user.clear(amount);
    await user.type(amount, "-1");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter an amount from 0 to 1,000,000.",
    );
    expect(state.save).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText(/700/)).toBeTruthy();
  });
});
