// Phase 3 — organizer view of event-level submissions.
//
// One event submission fans out into ordinary tournament-scoped registrations
// linked by `parent_registration_id`. These tests assert the organizer grouping
// is a pure regrouping of those canonical rows: no recomputed status, no
// recomputed payment state, no invented registration numbers, and standalone
// tournament registrations untouched.

import { describe, expect, it } from "vitest";

import {
  groupEventSubmissions,
  type EventCenterRecentRegistration,
} from "@/lib/registration/eventCenter";

type Row = EventCenterRecentRegistration & { parent_registration_id: string | null };

function row(patch: Partial<Row>): Row {
  return {
    id: patch.id ?? "r1",
    full_name: patch.full_name ?? "Siva Pullaiah Mangali",
    tournament_id: patch.tournament_id ?? "t1",
    tournament_name: patch.tournament_name ?? "U9",
    tournament_slug: patch.tournament_slug ?? "u9",
    registration_number:
      "registration_number" in patch ? (patch.registration_number ?? null) : "U9-0007",
    status: patch.status ?? "pending",
    payment_status: patch.payment_status ?? null,
    submitted_at: patch.submitted_at ?? "2026-08-01T10:00:00.000Z",
    parent_registration_id: patch.parent_registration_id ?? null,
  };
}

describe("groupEventSubmissions", () => {
  it("groups the child registrations of one event submission under their parent", () => {
    const groups = groupEventSubmissions([
      row({
        id: "c1",
        parent_registration_id: "p1",
        tournament_name: "U9",
        registration_number: "U9-0007",
      }),
      row({
        id: "c2",
        parent_registration_id: "p1",
        tournament_id: "t2",
        tournament_name: "U15",
        tournament_slug: "u15",
        registration_number: "U15-0003",
      }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.full_name).toBe("Siva Pullaiah Mangali");
    expect(groups[0]!.entries.map((entry) => entry.tournament_name)).toEqual(["U15", "U9"]);
    expect(groups[0]!.entries.map((entry) => entry.registration_number)).toEqual([
      "U15-0003",
      "U9-0007",
    ]);
  });

  it("ignores standalone tournament registrations", () => {
    const groups = groupEventSubmissions([
      row({ id: "s1", parent_registration_id: null }),
      row({ id: "c1", parent_registration_id: "p1" }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.entries.map((entry) => entry.registration_id)).toEqual(["c1"]);
  });

  it("keeps separate submissions separate", () => {
    const groups = groupEventSubmissions([
      row({ id: "c1", parent_registration_id: "p1", submitted_at: "2026-08-01T10:00:00.000Z" }),
      row({
        id: "c2",
        parent_registration_id: "p2",
        full_name: "Another Player",
        submitted_at: "2026-08-02T10:00:00.000Z",
      }),
    ]);

    expect(groups.map((group) => group.parent_registration_id)).toEqual(["p2", "p1"]);
  });

  it("reports the canonical child status and payment status without recomputation", () => {
    const groups = groupEventSubmissions([
      row({
        id: "c1",
        parent_registration_id: "p1",
        status: "approved",
        payment_status: "approved",
      }),
      row({
        id: "c2",
        parent_registration_id: "p1",
        tournament_name: "U15",
        status: "waitlisted",
        payment_status: "pending",
      }),
    ]);

    const byName = new Map(groups[0]!.entries.map((entry) => [entry.tournament_name, entry]));
    expect(byName.get("U9")!.status).toBe("approved");
    expect(byName.get("U9")!.payment_status).toBe("approved");
    expect(byName.get("U15")!.status).toBe("waitlisted");
    expect(byName.get("U15")!.payment_status).toBe("pending");
  });

  it("keeps a pending child without a registration number as null, never generated in the client", () => {
    const groups = groupEventSubmissions([
      row({ id: "c1", parent_registration_id: "p1", registration_number: null }),
    ]);

    expect(groups[0]!.entries[0]!.registration_number).toBeNull();
  });

  it("uses the earliest child timestamp as the submission date", () => {
    const groups = groupEventSubmissions([
      row({ id: "c1", parent_registration_id: "p1", submitted_at: "2026-08-01T10:00:05.000Z" }),
      row({ id: "c2", parent_registration_id: "p1", submitted_at: "2026-08-01T10:00:01.000Z" }),
    ]);

    expect(groups[0]!.submitted_at).toBe("2026-08-01T10:00:01.000Z");
  });
});
