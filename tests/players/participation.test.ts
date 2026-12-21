import { describe, expect, it } from "vitest";
import {
  formatParticipation,
  formatParticipationDate,
  participationStatusLabel,
  summarizeParticipation,
  type ParticipationEntry,
} from "@/lib/registration/participation";

function entry(over: Partial<ParticipationEntry> & { player_id: string }): ParticipationEntry {
  return {
    registration_id: over.registration_id ?? Math.random().toString(36).slice(2),
    player_id: over.player_id,
    registration_number: over.registration_number ?? null,
    status: over.status ?? "approved",
    scope: over.scope ?? "tournament",
    name: over.name ?? "Tournament",
    date: over.date ?? "2026-08-01T00:00:00.000Z",
  };
}

describe("player participation summary", () => {
  it("summarizes a single tournament registration", () => {
    const map = summarizeParticipation([
      entry({ player_id: "p1", registration_number: "U12-0001" }),
    ]);
    const s = map.get("p1")!;
    expect(s.primaryNumber).toBe("U12-0001");
    expect(s.extraCount).toBe(0);
    expect(formatParticipation(s)).toBe("1 tournament");
  });

  it("summarizes multiple tournament registrations without duplicating the player", () => {
    const map = summarizeParticipation([
      entry({ player_id: "p1", registration_number: "U12-0005" }),
      entry({ player_id: "p1", registration_number: "U14-0001" }),
      entry({ player_id: "p1", registration_number: "BLZ-0008" }),
    ]);
    expect(map.size).toBe(1);
    const s = map.get("p1")!;
    expect(s.primaryNumber).toBe("U12-0005");
    expect(s.extraCount).toBe(2);
    expect(formatParticipation(s)).toBe("3 tournaments");
  });

  it("handles event-only participation", () => {
    const s = summarizeParticipation([
      entry({
        player_id: "p2",
        scope: "event",
        registration_number: "EV-0001",
        name: "Summer Fest",
      }),
    ]).get("p2")!;
    expect(formatParticipation(s)).toBe("1 event");
  });

  it("handles mixed tournament and event participation", () => {
    const s = summarizeParticipation([
      entry({ player_id: "p3", registration_number: "U12-0005" }),
      entry({ player_id: "p3", registration_number: "U14-0002" }),
      entry({ player_id: "p3", registration_number: "BLZ-0008" }),
      entry({ player_id: "p3", scope: "event", registration_number: "EV-0003" }),
    ]).get("p3")!;
    expect(formatParticipation(s)).toBe("3 tournaments · 1 event");
    expect(s.total).toBe(4);
  });

  it("returns nothing for a player with no registrations", () => {
    expect(summarizeParticipation([]).get("nobody")).toBeUndefined();
  });

  it("keeps independent per-tournament sequences verbatim", () => {
    const s = summarizeParticipation([
      entry({ player_id: "p4", registration_number: "U12-0001" }),
      entry({ player_id: "p4", registration_number: "U14-0001" }),
    ]).get("p4")!;
    expect(s.entries.map((e) => e.registration_number)).toEqual(["U12-0001", "U14-0001"]);
  });

  it("falls back to a later issued number when the first has none", () => {
    const s = summarizeParticipation([
      entry({ player_id: "p5", status: "pending", registration_number: null }),
      entry({ player_id: "p5", registration_number: "U12-0009" }),
    ]).get("p5")!;
    expect(s.primaryNumber).toBe("U12-0009");
  });

  it("formats statuses and dates", () => {
    expect(participationStatusLabel("checked_in")).toBe("Checked in");
    expect(formatParticipationDate("2026-08-14T10:00:00.000Z")).toBe("Aug 2026");
    expect(formatParticipationDate(null)).toBeNull();
    expect(formatParticipationDate("not-a-date")).toBeNull();
  });
});
