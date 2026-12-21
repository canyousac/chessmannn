// @vitest-environment jsdom
// Public event page hero refinement: the desktop summary card beside the
// banner, the mobile information list, and the presentation-only pricing
// summary (never a single invented price for multi-priced events).

import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

import { emptyEventDetails } from "@/lib/events/event-details";
import { buildEventInformationRows } from "@/components/registration/public/event/EventInformationPanel";
import { EventInfoList } from "@/components/registration/public/event/EventInfoList";
import { EventSummaryCard } from "@/components/registration/public/event/EventSummaryCard";
import { summarizeEventPricing } from "@/lib/registration/eventPricing";

const event = {
  venue: "RMZ Millenia",
  city: "Bengaluru",
  country: null,
  start_date: "2026-08-23",
  end_date: "2026-08-23",
};

const details = {
  ...emptyEventDetails,
  start_time: "10:00",
  duration: "3 Hours",
  age_limit: "3yrs+",
  languages: "English, Hindi",
};

const rows = buildEventInformationRows(details, event);

describe("event pricing summary", () => {
  it("shows a single price when every tournament costs the same", () => {
    expect(
      summarizeEventPricing([
        { entry_fee: 199, currency: "INR" },
        { entry_fee: 199, currency: "INR" },
      ]),
    ).toEqual({ label: "₹199", multiple: false });
  });

  it("never invents one price for differently priced tournaments", () => {
    const summary = summarizeEventPricing([
      { entry_fee: 500, currency: "INR" },
      { entry_fee: 200, currency: "INR" },
    ]);
    expect(summary?.multiple).toBe(true);
    expect(summary?.label).toBe("From ₹200");
  });

  it("handles free entry, mixed currencies and no tournaments", () => {
    expect(summarizeEventPricing([{ entry_fee: 0, currency: "INR" }])?.label).toBe("Free entry");
    expect(
      summarizeEventPricing([
        { entry_fee: 10, currency: "USD" },
        { entry_fee: 200, currency: "INR" },
      ])?.label,
    ).toBe("See tournaments");
    expect(summarizeEventPricing([])).toBeNull();
  });
});

describe("desktop event summary card", () => {
  it("lists the event metadata with price and CTA", () => {
    const onCta = vi.fn();
    render(<EventSummaryCard rows={rows} price="₹199" ctaLabel="Register" onCta={onCta} />);
    expect(screen.getByText("Sun 23 Aug 2026")).toBeTruthy();
    expect(screen.getByText("10:00 AM")).toBeTruthy();
    expect(screen.getByText("RMZ Millenia, Bengaluru")).toBeTruthy();
    expect(screen.getByText("₹199")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Register" }));
    expect(onCta).toHaveBeenCalledOnce();
    cleanup();
  });

  it("renders nothing without metadata or a price", () => {
    const { container } = render(
      <EventSummaryCard rows={[]} price={null} ctaLabel="Register" onCta={() => {}} />,
    );
    expect(container.textContent).toBe("");
    cleanup();
  });
});

describe("mobile event information list", () => {
  it("renders compact value rows without a bordered card", () => {
    const { container } = render(<EventInfoList rows={rows} />);
    expect(screen.getByText("3 Hours")).toBeTruthy();
    expect(screen.getByText("English, Hindi")).toBeTruthy();
    expect(container.querySelector(".rounded-lg.border")).toBeNull();
    cleanup();
  });

  it("hides missing optional metadata instead of placeholders", () => {
    const empty = buildEventInformationRows(emptyEventDetails, {
      venue: null,
      city: null,
      country: null,
      start_date: null,
      end_date: null,
    });
    const { container } = render(<EventInfoList rows={empty} />);
    expect(container.textContent).toBe("");
    cleanup();
  });
});
