// The admin Registration Module and the public registration page must agree.
// Registration now closes automatically once the tournament finishes.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import { resolveCapacity } from "@/lib/registration/capacity";
import {
  resolveRegistrationAvailability,
  isRegistrationBlockedByPhase,
} from "@/lib/registration/availability";

const capacity = (used: number, max: number | null, waitlistEnabled = false) =>
  resolveCapacity({
    capacity: max,
    approved: used,
    pending: 0,
    waitlisted: 0,
    waitlistEnabled,
  });

describe("registration availability — single source of truth", () => {
  it("D. published form, open window, seats available → open", () => {
    const result = resolveRegistrationAvailability({
      formStatus: "published",
      opensAt: null,
      closesAt: null,
      tournamentStatus: "running",
      capacity: capacity(6, 40),
    });
    expect(result.state).toBe("open");
    expect(result.isOpen).toBe(true);
    expect(result.reason).toBeNull();
  });

  it("A. toggle OFF (form closed) → closed", () => {
    const result = resolveRegistrationAvailability({
      formStatus: "closed",
      capacity: capacity(6, 40),
    });
    expect(result.state).toBe("closed");
    expect(result.reason).toMatch(/closed/i);
  });

  it("draft forms are never publicly open", () => {
    expect(
      resolveRegistrationAvailability({ formStatus: "draft", capacity: capacity(0, 40) }).isOpen,
    ).toBe(false);
  });

  it("B. capacity exhausted with no waiting list → full, not closed", () => {
    const result = resolveRegistrationAvailability({
      formStatus: "published",
      capacity: capacity(40, 40),
    });
    expect(result.state).toBe("full");
    expect(result.reason).not.toMatch(/^Registration for this tournament is closed/);
  });

  it("full with a waiting list stays open (waitlist decision)", () => {
    const result = resolveRegistrationAvailability({
      formStatus: "published",
      capacity: capacity(40, 40, true),
    });
    expect(result.state).toBe("open");
  });

  it("C. deadline passed → closed", () => {
    const result = resolveRegistrationAvailability({
      formStatus: "published",
      closesAt: new Date("2020-01-01T00:00:00Z").toISOString(),
      capacity: capacity(6, 40),
    });
    expect(result.state).toBe("closed");
    expect(result.reason).toBe("Registrations are closed");
  });

  it("window not started → not_open_yet", () => {
    const result = resolveRegistrationAvailability({
      formStatus: "published",
      opensAt: new Date(Date.now() + 86_400_000).toISOString(),
      capacity: capacity(0, 40),
    });
    expect(result.state).toBe("not_open_yet");
  });

  it("archived tournament or event closes registration", () => {
    expect(
      resolveRegistrationAvailability({
        formStatus: "published",
        tournamentStatus: "archived",
        capacity: capacity(0, 40),
      }).state,
    ).toBe("closed");
    expect(
      resolveRegistrationAvailability({
        formStatus: "published",
        eventStatus: "archived",
        capacity: capacity(0, 40),
      }).state,
    ).toBe("closed");
  });

  it("phase rule: a finished tournament closes every form", () => {
    expect(isRegistrationBlockedByPhase("finished", "published")).toBe(true);
    expect(isRegistrationBlockedByPhase("finished", "draft")).toBe(true);
    expect(isRegistrationBlockedByPhase("archived", "published")).toBe(true);
    expect(isRegistrationBlockedByPhase("running", "published")).toBe(false);
  });

  it("the SQL write path mirrors the same phase rule", () => {
    const sql = readFileSync(
      "db/migrations/20260889000000_registration_closes_with_lifecycle.sql",
      "utf8",
    );
    expect(sql).toContain("t.status in ('finished', 'archived')");
    expect(sql).toContain("REGISTRATION_CLOSED");
  });
});
