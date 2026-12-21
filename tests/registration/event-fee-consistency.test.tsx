// @vitest-environment jsdom
// One event registration fee, shown identically before and after "Complete
// Registration". Regression cover for the bug where the review summary said
// "Free" while the payment step resolved the saved ₹300.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  PRICING_PLACEHOLDER,
  RegistrationCheckoutPage,
  type CheckoutTournamentSelection,
} from "@/components/registration/public/RegistrationCheckoutPage";
import { buildTournamentOptions } from "@/lib/registration/eventEntries";
import { normalizeTournamentSelection } from "@/lib/registration/tournamentSelection";
import { toEventFee } from "@/services/registration/publicEventRegistration.functions";

window.matchMedia =
  window.matchMedia ||
  ((query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList);

afterEach(cleanup);

const target = { title: "Summer Championship", bannerUrl: null, date: null, time: null };

function tournaments(count: number) {
  return buildTournamentOptions(
    Array.from({ length: count }, (_, index) => ({
      tournament_id: `00000000-0000-0000-0000-00000000000${index + 1}`,
      name: ["Rapid", "Blitz", "Classical"][index] ?? `T${index + 1}`,
      slug: `t-${index + 1}`,
      token: `token-${index + 1}`,
      capacity: null,
      waitlist_enabled: false,
      opens_at: null,
      closes_at: null,
      // Deliberately non-zero: the event fee must ignore per-tournament amounts.
      entry_fee: 500,
      currency: "INR",
      consumed: 0,
      waiting: 0,
      full: false,
    })),
  );
}

function selection(
  count: number,
  selectedCount: number,
  config = normalizeTournamentSelection({ mode: "multiple", maxSelections: 3 }),
): CheckoutTournamentSelection {
  const options = tournaments(count);
  const countOk = config.mode === "none" || selectedCount > 0;
  return {
    config,
    tournaments: options,
    selectedIds: options.slice(0, selectedCount).map((option) => option.tournament_id),
    countMessage: countOk
      ? null
      : config.mode === "single"
        ? "Select one tournament to continue."
        : "Select at least one tournament to continue.",
    countOk,
  };
}

function renderCheckout(props: Partial<Parameters<typeof RegistrationCheckoutPage>[0]> = {}) {
  return render(
    <RegistrationCheckoutPage
      target={target}
      fields={[]}
      answers={{}}
      onChange={() => {}}
      honeypot=""
      onHoneypotChange={() => {}}
      onSubmit={() => {}}
      {...props}
    />,
  );
}

function totalRow() {
  return screen.getByText("Total", { selector: ".ln span" }).parentElement!.textContent ?? "";
}

describe("event registration fee consistency", () => {
  it("A. shows the saved event fee with zero tournaments", () => {
    renderCheckout({ eventFee: { amount: 300, currency: "INR" } });
    expect(screen.getByText("Entry").parentElement!.textContent).toContain("300");
    expect(totalRow()).toContain("300");
    expect(screen.queryByText("Free")).toBeNull();
    expect(screen.getByRole("button", { name: "Proceed to Payment" })).toBeTruthy();
  });

  it("B. shows the event fee with one tournament selected", () => {
    renderCheckout({
      eventFee: { amount: 300, currency: "INR" },
      tournamentSelection: selection(1, 1),
    });
    expect(totalRow()).toContain("300");
    expect(totalRow()).not.toContain("500");
  });

  it("C. never multiplies the event fee by the number of selected tournaments", () => {
    renderCheckout({
      eventFee: { amount: 300, currency: "INR" },
      tournamentSelection: selection(3, 3),
    });
    const total = totalRow();
    expect(total).toContain("300");
    expect(total).not.toContain("900");
    expect(total).not.toContain("600");
    expect(total).not.toContain("1,500");
  });

  it("D. shows Free and skips payment only for a confirmed zero fee", () => {
    renderCheckout({ eventFee: null, entryFee: 0 });
    expect(totalRow()).toContain("Free");
    expect(screen.getByRole("button", { name: "Complete Registration" })).toBeTruthy();
  });

  it("E. keeps the amount visible for the pay-later/paid path", () => {
    renderCheckout({ eventFee: { amount: 300, currency: "INR" }, entryLabel: "₹300" });
    expect(totalRow()).toContain("300");
    expect(screen.queryByText("Free")).toBeNull();
  });

  it("F. leaves standalone tournament pricing on its own fee source", () => {
    renderCheckout({ eventFee: null, entryFee: 750, entryLabel: "₹750" });
    expect(totalRow()).toContain("750");
  });

  it("G. never falls back to Free while the fee is still loading", () => {
    renderCheckout({ eventFee: null, pricingPending: true });
    expect(screen.queryByText("Free")).toBeNull();
    expect(totalRow()).toContain(PRICING_PLACEHOLDER);
    const cta = screen.getByRole("button", { name: "Loading…" });
    expect(cta.hasAttribute("disabled")).toBe(true);
  });
});

describe("tournament selection checkout validation", () => {
  it("shows one warning and neutral totals when exactly one tournament is missing", () => {
    const { container } = renderCheckout({
      eventFee: { amount: 700, currency: "INR" },
      tournamentSelection: selection(2, 0, normalizeTournamentSelection({ mode: "single" })),
    });

    expect(screen.getByText("Select a tournament")).toBeTruthy();
    expect(screen.getAllByText("Select one tournament to continue.")).toHaveLength(1);
    expect(totalRow()).toContain("—");
    expect(totalRow()).not.toContain("Select one tournament to continue.");
    const stickyFooter = container.querySelector(".checkout-stick")!;
    expect(stickyFooter.textContent).toContain("—");
    expect(stickyFooter.textContent).not.toContain("Select one tournament to continue.");
    expect(
      screen.getByRole("button", { name: "Mobile Complete Registration" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("shows the selected tournament fee and updates the sticky total", () => {
    const { container } = renderCheckout({
      tournamentSelection: selection(1, 1, normalizeTournamentSelection({ mode: "single" })),
    });

    expect(
      screen.getByText("Entry", { selector: ".ln span" }).parentElement?.textContent,
    ).toContain("Rapid");
    expect(totalRow()).toContain("500");
    expect(container.querySelector(".checkout-stick")?.textContent).toContain("500");
    expect(
      screen.getByRole("button", { name: "Mobile Proceed to Payment" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  it("keeps the total neutral for an invalid multiple selection", () => {
    const invalidSelection = {
      ...selection(2, 2, normalizeTournamentSelection({ mode: "multiple", maxSelections: 1 })),
      countOk: false,
      countMessage: "Select no more than one tournament to continue.",
    };
    const { container } = renderCheckout({ tournamentSelection: invalidSelection });

    expect(totalRow()).toContain("—");
    expect(screen.getByRole("alert").textContent).toBe(invalidSelection.countMessage);
    expect(container.querySelector(".checkout-stick")?.textContent).toContain("—");
    expect(
      screen.getByRole("button", { name: "Mobile Complete Registration" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("shows Free for a valid free tournament", () => {
    const freeSelection = selection(1, 1, normalizeTournamentSelection({ mode: "single" }));
    const tournamentSelection = {
      ...freeSelection,
      tournaments: freeSelection.tournaments.map((option) => ({ ...option, entry_fee: 0 })),
    };
    const { container } = renderCheckout({ tournamentSelection });

    expect(totalRow()).toContain("Free");
    expect(container.querySelector(".checkout-stick")?.textContent).toContain("Free");
    expect(
      screen.getByRole("button", { name: "Mobile Complete Registration" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  it("blocks an empty one-or-more selection with a placeholder total", () => {
    const { container } = renderCheckout({ tournamentSelection: selection(2, 0) });

    expect(totalRow()).toContain("—");
    expect(totalRow()).not.toContain("Select at least one tournament to continue.");
    expect(container.querySelector(".checkout-stick")?.textContent).toContain("—");
    expect(
      screen.getByRole("button", { name: "Mobile Complete Registration" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("leaves organizer-assigned mode without participant selection", () => {
    renderCheckout({
      tournamentSelection: selection(0, 0, normalizeTournamentSelection({ mode: "none" })),
    });

    expect(totalRow()).toContain("Free");
    expect(
      screen.getByRole("button", { name: "Complete Registration" }).hasAttribute("disabled"),
    ).toBe(false);
  });
});

describe("public event registration structure", () => {
  it("keeps player, tournament, additional information, and summary in one event checkout", () => {
    renderCheckout({
      eventLayout: true,
      eventFee: { amount: 300, currency: "INR" },
      tournamentSelection: selection(2, 1),
      fields: [
        {
          key: "full_name",
          label: "Full name",
          type: "text",
          required: true,
          system: true,
          helpText: null,
          position: 0,
          config: {},
        },
        {
          key: "club_name",
          label: "Club name",
          type: "text",
          required: false,
          system: false,
          helpText: null,
          position: 1,
          config: {},
        },
      ],
    });

    expect(screen.getByRole("heading", { name: "Player details" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Tournament selection" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Registration information" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Registration Summary" })).toBeTruthy();
    expect(screen.getAllByText("Rapid").length).toBeGreaterThanOrEqual(2);
    expect(totalRow()).toContain("300");
  });

  it("does not apply the event-only field grouping to standalone checkout", () => {
    renderCheckout({
      entryFee: 750,
      fields: [
        {
          key: "club_name",
          label: "Club name",
          type: "text",
          required: false,
          system: false,
          helpText: null,
          position: 0,
          config: {},
        },
      ],
    });

    expect(screen.getByLabelText("Club name")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Registration information" })).toBeNull();
  });
});

describe("toEventFee — the single fee resolver", () => {
  it("resolves the saved amount and currency", () => {
    expect(toEventFee("300.00", "INR")).toEqual({ amount: 300, currency: "INR" });
  });

  it("treats a confirmed zero as free and defaults the currency", () => {
    expect(toEventFee(0, null)).toBeNull();
    expect(toEventFee(250, null)).toEqual({ amount: 250, currency: "INR" });
  });
});
