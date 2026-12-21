import { describe, expect, it } from "vitest";

import {
  buildCalendarEvent,
  buildCalendarLocation,
  calendarFileName,
} from "@/lib/registration/calendarEvent";

const base = {
  uid: "registration-token@chessmanager",
  title: "Bengaluru Rapid Open",
  startDate: "2026-09-20",
  venueName: "Sarjapur Social - Marathahalli Rd",
  venueAddress: "BENGALURU, India",
};

describe("calendar event", () => {
  it("uses the real name, date, time and venue", () => {
    const ics = buildCalendarEvent({ ...base, startTime: "10:00" })!;
    expect(ics).toContain("SUMMARY:Bengaluru Rapid Open");
    expect(ics).toContain("DTSTART:20260920T100000");
    expect(ics).toContain("LOCATION:Sarjapur Social - Marathahalli Rd\\, BENGALURU\\, India");
  });

  it("falls back to an all-day event when no start time is set", () => {
    const ics = buildCalendarEvent(base)!;
    expect(ics).toContain("DTSTART;VALUE=DATE:20260920");
    expect(ics).toContain("DTEND;VALUE=DATE:20260921");
  });

  it("spans multi-day events", () => {
    const ics = buildCalendarEvent({ ...base, endDate: "2026-09-22" })!;
    expect(ics).toContain("DTEND;VALUE=DATE:20260923");
  });

  it("returns null without a real start date", () => {
    expect(buildCalendarEvent({ ...base, startDate: "" })).toBeNull();
  });

  it("builds a location only from the values present", () => {
    expect(buildCalendarLocation({ ...base, venueAddress: null })).toBe(
      "Sarjapur Social - Marathahalli Rd",
    );
    expect(buildCalendarLocation({ ...base, venueName: null, venueAddress: null })).toBeNull();
  });

  it("suggests a safe file name", () => {
    expect(calendarFileName("Bengaluru Rapid Open")).toBe("bengaluru-rapid-open.ics");
  });
});
