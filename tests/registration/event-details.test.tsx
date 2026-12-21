// @vitest-environment jsdom
// Public event information (date, time, duration, age, languages, location)
// and the About section, including backward compatibility for events that have
// none of the new metadata.

import { describe, expect, it } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

import {
  emptyEventDetails,
  formatEventDateRange,
  formatEventDay,
  formatEventLocationLine,
  formatStartTime,
  parseEventDetails,
} from "@/lib/events/event-details";
import { emptyBranding, parseBranding } from "@/lib/events/registration-branding";
import {
  EventInformationPanel,
  buildEventInformationRows,
} from "@/components/registration/public/event/EventInformationPanel";
import { EventDescription } from "@/components/registration/public/event/EventDescription";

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

describe("event detail formatting", () => {
  it("formats a date as a human day", () => {
    expect(formatEventDay("2026-08-23")).toBe("Sun 23 Aug 2026");
    expect(formatEventDay(null)).toBeNull();
    expect(formatEventDay("nonsense")).toBeNull();
  });

  it("collapses a single-day range and keeps multi-day ranges", () => {
    expect(formatEventDateRange("2026-08-23", "2026-08-23")).toBe("Sun 23 Aug 2026");
    expect(formatEventDateRange("2026-08-23", "2026-08-25")).toBe(
      "Sun 23 Aug 2026 – Tue 25 Aug 2026",
    );
    expect(formatEventDateRange(null, null)).toBeNull();
  });

  it("formats the start time for humans", () => {
    expect(formatStartTime("10:00")).toBe("10:00 AM");
    expect(formatStartTime("00:30")).toBe("12:30 AM");
    expect(formatStartTime("18:05")).toBe("6:05 PM");
    expect(formatStartTime("")).toBeNull();
  });

  it("prefers the organizer location override over venue and city", () => {
    expect(formatEventLocationLine(emptyEventDetails, event)).toBe("RMZ Millenia, Bengaluru");
    expect(formatEventLocationLine({ ...emptyEventDetails, location: "Online" }, event)).toBe(
      "Online",
    );
    expect(
      formatEventLocationLine(emptyEventDetails, { venue: null, city: null, country: null }),
    ).toBeNull();
  });
});

describe("event details persistence", () => {
  it("round-trips saved details through the branding document", () => {
    const parsed = parseBranding({ details });
    expect(parsed.details.duration).toBe("3 Hours");
    expect(parsed.details.age_limit).toBe("3yrs+");
    expect(parsed.details.languages).toBe("English, Hindi");
    expect(parsed.details.start_time).toBe("10:00");
  });

  it("keeps existing events without metadata on the defaults", () => {
    expect(parseBranding({}).details).toEqual(emptyEventDetails);
    expect(parseEventDetails(undefined)).toEqual(emptyEventDetails);
    expect(emptyBranding.details).toEqual(emptyEventDetails);
  });

  it("does not disturb social metadata", () => {
    const parsed = parseBranding({
      details,
      social: { image: "https://cdn.test/og.png", title: "T", description: "D", cta: "Register" },
    });
    expect(parsed.social.image).toBe("https://cdn.test/og.png");
    expect(parsed.social.title).toBe("T");
  });
});

describe("event information panel", () => {
  it("renders every provided field with its label", () => {
    render(<EventInformationPanel rows={buildEventInformationRows(details, event)} />);
    expect(screen.getByText("Sun 23 Aug 2026")).toBeTruthy();
    expect(screen.getByText("10:00 AM")).toBeTruthy();
    expect(screen.getByText("3 Hours")).toBeTruthy();
    expect(screen.getByText("3yrs+")).toBeTruthy();
    expect(screen.getByText("English, Hindi")).toBeTruthy();
    expect(screen.getByText("RMZ Millenia, Bengaluru")).toBeTruthy();
    cleanup();
  });

  it("hides missing optional fields instead of showing placeholders", () => {
    const rows = buildEventInformationRows(emptyEventDetails, {
      venue: null,
      city: null,
      country: null,
      start_date: null,
      end_date: null,
    });
    expect(rows).toHaveLength(0);
    const { container } = render(<EventInformationPanel rows={rows} />);
    expect(container.textContent).toBe("");
    cleanup();
  });

  it("shows optional location details under the location", () => {
    const rows = buildEventInformationRows(
      { ...emptyEventDetails, location_details: "Level 3, Gate B" },
      event,
    );
    render(<EventInformationPanel rows={rows} />);
    expect(screen.getByText("Level 3, Gate B")).toBeTruthy();
    cleanup();
  });
});

describe("about the event", () => {
  it("shows the organizer intro and description", () => {
    render(
      <EventDescription
        description="A friendly rapid event."
        intro="Join Men championship by Vishal Chess Academy."
      />,
    );
    expect(screen.getByText("About the event")).toBeTruthy();
    expect(screen.getByText("Join Men championship by Vishal Chess Academy.")).toBeTruthy();
    expect(screen.getByText("A friendly rapid event.")).toBeTruthy();
    cleanup();
  });

  it("expands long text with Read more", () => {
    render(<EventDescription description={"chess ".repeat(120)} />);
    const button = screen.getByRole("button", { name: "Read more" });
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Read less" })).toBeTruthy();
    cleanup();
  });

  it("renders nothing when there is no description at all", () => {
    const { container } = render(<EventDescription description={null} />);
    expect(container.textContent).toBe("");
    cleanup();
  });
});
