// @vitest-environment jsdom
// Payments dashboard — rendered-DOM smoke tests.
//
// These render the REAL overview sections with static props (no server
// function, no database, no query client) and assert the numbers and labels
// an organizer actually reads. They catch render-time faults — bad imports,
// hook mistakes, missing tokens — that a build alone cannot.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PaymentKpis } from "@/components/payment/dashboard/PaymentKpis";
import { PaymentMethodsDonut } from "@/components/payment/dashboard/PaymentMethodsDonut";
import { PaymentsByTournament } from "@/components/payment/dashboard/PaymentsByTournament";
import { PaymentTrendChart } from "@/components/payment/dashboard/PaymentTrendChart";
import { RecentRefunds } from "@/components/payment/dashboard/RecentRefunds";
import type { DashboardTotals } from "@/lib/payment/dashboard";

afterEach(cleanup);

// jsdom has no matchMedia; the KPI count-up reads it to honour reduced motion.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }),
});

const TOTALS: DashboardTotals = {
  collected: 58400,
  refunded: 2500,
  net: 55900,
  paidCount: 42,
  pendingCount: 3,
  failedCount: 1,
};

const PREVIOUS: DashboardTotals = {
  collected: 40000,
  refunded: 1000,
  net: 39000,
  paidCount: 30,
  pendingCount: 2,
  failedCount: 2,
};

describe("PaymentKpis", () => {
  it("renders the four KPI labels with formatted values", () => {
    render(<PaymentKpis totals={TOTALS} previous={PREVIOUS} currency="INR" />);
    expect(screen.getByText("Total collected")).toBeTruthy();
    expect(screen.getByText("Successful payments")).toBeTruthy();
    expect(screen.getByText("Total refunded")).toBeTruthy();
    expect(screen.getByText("Net amount")).toBeTruthy();
    expect(screen.getAllByText(/₹/).length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText("42")).toBeTruthy();
  });
});

describe("PaymentTrendChart", () => {
  it("uses compact rounded axis values and shows the selected day's actual totals", () => {
    render(
      <PaymentTrendChart
        trend={[{ date: "2026-09-01", collected: 18000, refunded: 600 }]}
        currency="INR"
      />,
    );
    expect(screen.getByText("₹20K")).toBeTruthy();
    fireEvent.focus(screen.getByRole("button"));
    expect(screen.getByRole("status").textContent).toContain("Collected ₹18000");
    expect(screen.getByRole("status").textContent).toContain("Refunded ₹600");
  });

  it("renders one accessible column per day with collected and refunded totals", () => {
    render(
      <PaymentTrendChart
        trend={[
          { date: "2026-03-09", collected: 0, refunded: 0 },
          { date: "2026-03-10", collected: 800, refunded: 0 },
          { date: "2026-03-11", collected: 600, refunded: 100 },
        ]}
        currency="INR"
      />,
    );
    expect(screen.getByText("Payment trend")).toBeTruthy();
    const columns = screen.getAllByRole("button");
    expect(columns).toHaveLength(3);
    expect(columns[2]?.getAttribute("aria-label")).toContain("collected ₹600");
    expect(columns[2]?.getAttribute("aria-label")).toContain("refunded ₹100");
  });
});

describe("PaymentMethodsDonut", () => {
  it("renders the legend with method shares and amounts", () => {
    render(
      <PaymentMethodsDonut
        methods={[
          { key: "UPI QR", label: "UPI QR", amount: 58800, count: 30, share: 0.7 },
          { key: "Gateway", label: "Gateway", amount: 25200, count: 12, share: 0.3 },
        ]}
        total={84000}
        currency="INR"
      />,
    );
    expect(screen.getByText("Payment methods")).toBeTruthy();
    expect(screen.getByText("UPI QR")).toBeTruthy();
    expect(screen.getByText("Gateway")).toBeTruthy();
    expect(screen.getByText("70%")).toBeTruthy();
    expect(screen.getByText("30%")).toBeTruthy();
  });

  it("shows an empty message when nothing was collected", () => {
    render(<PaymentMethodsDonut methods={[]} total={0} currency="INR" />);
    expect(screen.getByText("No collected payments in this period.")).toBeTruthy();
  });

  it("keeps the full single-method ring and highlighted stroke inside its viewBox", () => {
    const { container } = render(
      <PaymentMethodsDonut
        methods={[{ key: "gateway", label: "Gateway", amount: 490, count: 1, share: 1 }]}
        total={490}
        currency="INR"
      />,
    );
    expect(screen.getByRole("img").getAttribute("viewBox")).toBe("0 0 42 42");
    const slice = container.querySelector("circle.sg");
    if (!slice) throw new Error("Missing payment slice");
    expect(slice.getAttribute("pathLength")).toBe("100");
    expect(slice.getAttribute("stroke-dasharray")).toBe("100 0");
    fireEvent.mouseEnter(slice);
    const outerRadius =
      Number(slice.getAttribute("r")) + Number(slice.getAttribute("stroke-width")) / 2;
    expect(outerRadius).toBeLessThan(Number(slice.getAttribute("cx")));
  });
});

describe("PaymentsByTournament", () => {
  it("toggles between tournament and event totals", () => {
    render(
      <PaymentsByTournament
        tournaments={[
          {
            id: "t1",
            name: "Summer Open",
            slug: "summer-open",
            amount: 28000,
            count: 48,
            refunds: 2,
          },
        ]}
        events={[{ id: "e1", name: "Summer Series", amount: 47500, count: 80, refunds: 3 }]}
        currency="INR"
      />,
    );
    // Mode defaults to "events", so switch to tournaments first.
    fireEvent.click(screen.getByRole("button", { name: "Standalone tournaments" }));
    expect(screen.getByText("Summer Open")).toBeTruthy();
    expect(screen.getByText("48 payments · 2 refunds")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Events" }));
    expect(screen.getByText("Summer Series")).toBeTruthy();
    expect(screen.getByText("80 payments · 3 refunds")).toBeTruthy();
  });
});

describe("RecentRefunds", () => {
  it("renders each refund with player, tournament and status wording", () => {
    render(
      <RecentRefunds
        refunds={[
          {
            id: "r1",
            playerName: "Rohan Verma",
            tournamentName: "City Championship",
            amount: 1000,
            currency: "INR",
            status: "succeeded",
            createdAt: "2026-03-10T10:00:00Z",
          },
        ]}
        currency="INR"
      />,
    );
    expect(screen.getByText("Rohan Verma")).toBeTruthy();
    expect(screen.getByText(/Refunded/)).toBeTruthy();
    expect(screen.getByText(/City Championship/)).toBeTruthy();
  });

  it("shows an empty message when there are no refunds", () => {
    render(<RecentRefunds refunds={[]} currency="INR" />);
    expect(screen.getByText("No refunds in this period.")).toBeTruthy();
  });
});
