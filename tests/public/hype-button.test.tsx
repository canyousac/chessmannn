// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  remove: vi.fn(),
  addGuest: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  toastMessage: vi.fn(),
  session: null as null | { user: { id: string } },
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: mocks.session } })),
    },
  },
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mocks.toastError(...args),
    success: (...args: unknown[]) => mocks.toastSuccess(...args),
    message: (...args: unknown[]) => mocks.toastMessage(...args),
  },
}));

vi.mock("@/services/public/listingHypes.functions", () => ({
  addListingHype: (...args: unknown[]) => mocks.add(...args),
  removeListingHype: (...args: unknown[]) => mocks.remove(...args),
  addGuestListingHype: (...args: unknown[]) => mocks.addGuest(...args),
  getListingHypeStates: vi.fn(),
}));

import { HypeButton } from "@/components/public/HypeButton";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.session = null;
});

function renderPill(overrides: Partial<Parameters<typeof HypeButton>[0]> = {}) {
  return render(
    <HypeButton
      listingType="event"
      listingId="11111111-1111-4111-8111-111111111111"
      listingName="Winter Open"
      count={128}
      hyped={false}
      {...overrides}
    />,
  );
}

describe("Join the Hype button", () => {
  it("lets a visitor hype without signing in and updates the count and active state", async () => {
    mocks.addGuest.mockResolvedValue({ hype_count: 129, viewer_hyped: true, already_hyped: false });
    renderPill();

    fireEvent.click(screen.getByRole("button", { name: /Join the Hype/ }));

    await waitFor(() => expect(screen.getByRole("button", { name: /Hyped/ })).toBeTruthy());
    expect(mocks.addGuest).toHaveBeenCalledWith({
      data: {
        listing_type: "event",
        listing_id: "11111111-1111-4111-8111-111111111111",
      },
    });
    expect(mocks.add).not.toHaveBeenCalled();
    const active = screen.getByRole("button", { name: /Hyped/ });
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.textContent).toContain("· 129");
    expect(mocks.toastSuccess).toHaveBeenCalledWith("You hyped Winter Open");
  });

  it("shows a friendly message when the visitor already hyped the listing", async () => {
    mocks.addGuest.mockResolvedValue({ hype_count: 129, viewer_hyped: true, already_hyped: true });
    renderPill();

    fireEvent.click(screen.getByRole("button", { name: /Join the Hype/ }));

    await waitFor(() =>
      expect(mocks.toastMessage).toHaveBeenCalledWith("You've already hyped Winter Open"),
    );
    const active = screen.getByRole("button", { name: /Hyped/ });
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.textContent).toContain("· 129");
  });

  it("shows the server's limit message and keeps the previous count", async () => {
    mocks.addGuest.mockRejectedValue(
      new Error("You've reached the hype limit for now. Please try again later."),
    );
    renderPill();

    fireEvent.click(screen.getByRole("button", { name: /Join the Hype/ }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "You've reached the hype limit for now. Please try again later.",
      ),
    );
    const button = screen.getByRole("button", { name: /Join the Hype/ });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.textContent).toContain("· 128");
  });

  it("adds one hype for a signed-in user and toggles their own hype", async () => {
    mocks.session = { user: { id: "user-1" } };
    mocks.add.mockResolvedValue({ hype_count: 129, viewer_hyped: true });
    renderPill();

    fireEvent.click(screen.getByRole("button", { name: /Join the Hype/ }));

    await waitFor(() => expect(screen.getByRole("button", { name: /Hyped/ })).toBeTruthy());
    expect(mocks.add).toHaveBeenCalledWith({
      data: {
        listing_type: "event",
        listing_id: "11111111-1111-4111-8111-111111111111",
      },
    });
    expect(mocks.addGuest).not.toHaveBeenCalled();
    const active = screen.getByRole("button", { name: /Hyped/ });
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.textContent).toContain("· 129");

    mocks.remove.mockResolvedValue({ hype_count: 128, viewer_hyped: false });
    fireEvent.click(active);
    await waitFor(() => expect(screen.getByRole("button", { name: /Join the Hype/ })).toBeTruthy());
    expect(screen.getByRole("button", { name: /Join the Hype/ }).textContent).toContain("· 128");
  });

  it("falls back to anonymous hype when a signed-in session is rejected", async () => {
    mocks.session = { user: { id: "user-1" } };
    mocks.add.mockRejectedValue(new Error("Sign in to join the hype."));
    mocks.addGuest.mockResolvedValue({ hype_count: 129, viewer_hyped: true, already_hyped: false });
    renderPill();

    fireEvent.click(screen.getByRole("button", { name: /Join the Hype/ }));

    await waitFor(() => expect(screen.getByRole("button", { name: /Hyped/ })).toBeTruthy());
    expect(mocks.addGuest).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Hyped/ }).textContent).toContain("· 129");
  });

  it("keeps the previous count and reports a failed request", async () => {
    mocks.session = { user: { id: "user-1" } };
    mocks.add.mockRejectedValue(new Error("Could not save your hype. Please try again."));
    renderPill();

    fireEvent.click(screen.getByRole("button", { name: /Join the Hype/ }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Could not save your hype. Please try again."),
    );
    const button = screen.getByRole("button", { name: /Join the Hype/ });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.textContent).toContain("· 128");
  });

  it("does not allow another hype when the listing is ineligible", () => {
    mocks.session = { user: { id: "user-1" } };
    renderPill({ eligible: false });
    const button = screen.getByRole("button", { name: /Join the Hype/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(mocks.add).not.toHaveBeenCalled();
    expect(mocks.addGuest).not.toHaveBeenCalled();
  });
});
