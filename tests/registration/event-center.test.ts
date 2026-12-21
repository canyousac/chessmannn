// Phase 2 — event-aware Registration Center aggregation.
//
// These cover the pure aggregation layer that the event Registration Center
// renders. They assert that event numbers are SUMS of the existing
// per-tournament registration/payment records — no new rules, no duplication.

import { describe, expect, it } from "vitest";

import { filterDirectory, groupDirectoryByEvent } from "@/lib/registration/directory";
import type { RegistrationDirectoryRow } from "@/lib/registration/directory";
import {
  countRegistrationStatuses,
  enabledEventTournaments,
  summarizeEventCenter,
  type EventCenterTournament,
} from "@/lib/registration/eventCenter";
import { ORGANIZATION_NAV } from "@/components/layout/WorkspaceSidebar";

function tournament(patch: Partial<EventCenterTournament>): EventCenterTournament {
  return {
    tournament_id: patch.tournament_id ?? "t1",
    name: patch.name ?? "Under 9",
    slug: patch.slug ?? "under-9",
    category: patch.category ?? "U9",
    form_status: patch.form_status ?? "published",
    capacity: patch.capacity ?? null,
    entry_fee: patch.entry_fee ?? 400,
    currency: patch.currency ?? "INR",
    registrations: patch.registrations ?? 0,
    pending: patch.pending ?? 0,
    approved: patch.approved ?? 0,
    waitlisted: patch.waitlisted ?? 0,
    collected: patch.collected ?? 0,
  };
}

function directoryRow(patch: Partial<RegistrationDirectoryRow>): RegistrationDirectoryRow {
  return {
    tournament_id: patch.tournament_id ?? "t1",
    tournament_name: patch.tournament_name ?? "Rapid U9",
    slug: patch.slug ?? "rapid-u9",
    form_status: patch.form_status ?? "published",
    registrations: patch.registrations ?? 12,
    pending: patch.pending ?? 2,
    collected: patch.collected ?? 4800,
    currency: patch.currency ?? "INR",
    event_id: patch.event_id ?? null,
    event_name: patch.event_name ?? null,
    event_slug: patch.event_slug ?? null,
  };
}

describe("event registration aggregation", () => {
  it("counts registration statuses with the existing status meanings", () => {
    const counts = countRegistrationStatuses([
      "pending",
      "payment_pending",
      "approved",
      "checked_in",
      "waitlisted",
      "rejected",
    ]);
    expect(counts).toEqual({ registrations: 6, pending: 2, approved: 2, waitlisted: 1 });
  });

  it("shows only registration-enabled tournaments", () => {
    const rows = [
      tournament({ tournament_id: "a", form_status: "published" }),
      tournament({ tournament_id: "b", form_status: "closed" }),
      tournament({ tournament_id: "c", form_status: "draft" }),
    ];
    expect(enabledEventTournaments(rows).map((r) => r.tournament_id)).toEqual(["a", "b"]);
  });

  it("aggregates registrations, pending, approved and fees across child tournaments", () => {
    const totals = summarizeEventCenter([
      tournament({
        tournament_id: "u9",
        registrations: 12,
        pending: 3,
        approved: 8,
        waitlisted: 1,
        collected: 4800,
      }),
      tournament({
        tournament_id: "u12",
        registrations: 18,
        pending: 4,
        approved: 14,
        collected: 9000,
        form_status: "closed",
      }),
      tournament({ tournament_id: "open", registrations: 8, approved: 8, collected: 6400 }),
    ]);

    expect(totals.tournaments).toBe(3);
    expect(totals.registrations).toBe(38);
    expect(totals.pending).toBe(7);
    expect(totals.approved).toBe(30);
    expect(totals.waitlisted).toBe(1);
    expect(totals.collected).toBe(20200);
    expect(totals.open).toBe(true);
  });

  it("reports a closed event when no child form is published", () => {
    const totals = summarizeEventCenter([
      tournament({ form_status: "closed" }),
      tournament({ tournament_id: "t2", form_status: "closed" }),
    ]);
    expect(totals.open).toBe(false);
  });

  it("returns empty totals for an event without registration forms", () => {
    expect(summarizeEventCenter([])).toMatchObject({
      tournaments: 0,
      registrations: 0,
      open: false,
    });
  });
});

describe("registration directory grouping", () => {
  const rows = [
    directoryRow({
      tournament_id: "u9",
      tournament_name: "Under 9",
      event_id: "e1",
      event_name: "Vishal Chess Championship 2026",
      event_slug: "vishal-2026",
      registrations: 12,
      collected: 4800,
    }),
    directoryRow({
      tournament_id: "u12",
      tournament_name: "Under 12",
      event_id: "e1",
      event_name: "Vishal Chess Championship 2026",
      event_slug: "vishal-2026",
      registrations: 26,
      collected: 10400,
      form_status: "closed",
    }),
    directoryRow({ tournament_id: "solo", tournament_name: "Weekend Blitz", registrations: 32 }),
  ];

  it("groups event tournaments and keeps standalone tournaments", () => {
    const grouped = groupDirectoryByEvent(rows);
    expect(grouped.events).toHaveLength(1);
    expect(grouped.events[0]!.tournaments).toHaveLength(2);
    expect(grouped.events[0]!.registrations).toBe(38);
    expect(grouped.events[0]!.collected).toBe(15200);
    expect(grouped.events[0]!.open).toBe(true);
    expect(grouped.standalone.map((r) => r.tournament_id)).toEqual(["solo"]);
  });

  it("searches by event name as well as tournament name", () => {
    expect(filterDirectory(rows, "vishal")).toHaveLength(2);
    expect(filterDirectory(rows, "blitz")).toHaveLength(1);
  });
});

describe("navigation contract", () => {
  it("keeps registration contextual: no global sidebar entry", () => {
    const labels = ORGANIZATION_NAV.map((item) => item.label);
    expect(labels).not.toContain("Registration Center");
    expect(labels).not.toContain("Check-in");
    expect(labels).toContain("Tournaments");
  });
});
