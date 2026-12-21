import { describe, expect, it } from "vitest";
import {
  getTournamentDisplayBadge,
  getTournamentDisplayStatus,
  resolveTournamentLifecycleDisplay,
} from "@/lib/tournaments/display-status";

const base = { status: "draft", is_public: true, num_rounds: 3, current_round: 0 };

describe("tournament display status", () => {
  it("never shows Draft: a public tournament with no rounds started is Published", () => {
    expect(getTournamentDisplayBadge(base).label).toBe("Published");
    expect(getTournamentDisplayBadge({ ...base, status: "registration" }).label).toBe("Published");
  });

  it("shows Running once a round has actually started", () => {
    expect(getTournamentDisplayStatus({ ...base, current_round: 2 })).toBe("running");
    expect(getTournamentDisplayStatus({ ...base, status: "running" })).toBe("running");
    expect(getTournamentDisplayStatus({ ...base, roundsStarted: 1 })).toBe("running");
  });

  it("regression: published tournament with round 2 in progress is never Draft", () => {
    expect(
      getTournamentDisplayBadge({
        status: "draft",
        is_public: true,
        num_rounds: 3,
        current_round: 2,
      }).label,
    ).toBe("Running");
  });

  it("does not start a tournament just because the start date arrived", () => {
    expect(getTournamentDisplayStatus({ ...base, start_date: "2000-01-01" } as never)).toBe(
      "published",
    );
  });

  it("closes on authoritative completion, not on a date alone", () => {
    expect(getTournamentDisplayStatus({ ...base, status: "finished" })).toBe("closed");
    // Archived is the organizer's explicit terminal state and outranks the
    // lifecycle in the badge; underneath, the lifecycle still reads as closed.
    expect(getTournamentDisplayStatus({ ...base, status: "archived" })).toBe("archived");
    expect(resolveTournamentLifecycleDisplay({ ...base, status: "archived" })).toBe("closed");
    expect(getTournamentDisplayStatus({ ...base, roundsCompleted: 3 })).toBe("closed");
    expect(getTournamentDisplayStatus({ ...base, roundsCompleted: 2 })).toBe("running");
    expect(getTournamentDisplayStatus({ ...base, current_round: 1, end_date: "2000-01-01" })).toBe(
      "running",
    );
  });

  it("treats Offline as visibility with the lifecycle preserved underneath", () => {
    const offline = { ...base, is_public: false, current_round: 2 };
    expect(getTournamentDisplayStatus(offline)).toBe("offline");
    expect(resolveTournamentLifecycleDisplay(offline)).toBe("running");
  });
});

describe("last round in progress after end date", () => {
  it("stays Running, not Closed, while the final round has no results", async () => {
    const { resolveTournamentLifecycleDisplay } = await import("@/lib/tournaments/display-status");
    expect(
      resolveTournamentLifecycleDisplay(
        { status: "running", num_rounds: 5, current_round: 5, end_date: "2026-10-25" },
        new Date("2026-10-28T08:00:00"),
      ),
    ).toBe("running");
  });
});
