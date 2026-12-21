// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FeeSaveHandle } from "@/components/payment/settings/EntryFeeEditor";

const state = vi.hoisted(() => ({
  settings: null as Record<string, unknown> | null,
  load: vi.fn(),
  save: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/services/payment/organizationPayment.functions", () => ({
  getEventFormPaymentSettings: state.load,
  getOrganizationPaymentMethod: vi.fn(() => Promise.resolve(null)),
  getPaymentProviderSelection: vi.fn(() => Promise.resolve({})),
  saveEventFormPaymentSettings: state.save,
}));

import { EventFormPaymentSettingsPanel } from "@/components/payment/settings/EventFormPaymentSettingsPanel";

afterEach(cleanup);

function renderPanel(onSaveHandleChange?: (handle: FeeSaveHandle | null) => void) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <EventFormPaymentSettingsPanel
        formId="form-1"
        eventId="event-1"
        onSaveHandleChange={onSaveHandleChange}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.settings = null;
  state.load.mockImplementation(() => Promise.resolve(state.settings));
  state.save.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve({
      id: "form-1",
      provider: data.provider,
      entry_fee: data.entryFee,
      currency: data.currency,
      custom_instructions: data.customInstructions,
      allow_free_registration: data.allowFreeRegistration,
    }),
  );
});

afterEach(() => vi.clearAllMocks());

describe("event-level registration pricing", () => {
  it("keeps an unset event fee out of the page until explicitly configured", async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByRole("button", { name: "Configure event fee" })).toBeTruthy();
    expect(screen.queryByLabelText("Entry fee")).toBeNull();
    expect(screen.queryByText("Free entry. Players skip the payment step.")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Configure event fee" }));
    expect(await screen.findByLabelText("Entry fee")).toBeTruthy();
    expect(screen.getByText("Free entry. Players skip the payment step.")).toBeTruthy();
  });

  it("loads existing event-level pricing and lets Discard restore the saved values", async () => {
    state.settings = {
      id: "form-1",
      provider: null,
      entry_fee: 500,
      currency: "INR",
      custom_instructions: null,
      allow_free_registration: false,
    };
    const handleChange = vi.fn();
    renderPanel(handleChange);

    const feeInput = (await screen.findByLabelText("Entry fee")) as HTMLInputElement;
    expect(feeInput.value).toBe("500");
    fireEvent.change(feeInput, { target: { value: "650" } });

    await waitFor(() =>
      expect(handleChange).toHaveBeenLastCalledWith(expect.objectContaining({ dirty: true })),
    );
    const handle = handleChange.mock.calls.at(-1)?.[0] as FeeSaveHandle;
    act(() => handle.discard());

    await waitFor(() => expect(feeInput.value).toBe("500"));
    expect(handleChange.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ dirty: false }));
  });
});
