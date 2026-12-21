// Phase 3 — event-level tournament selection rules.

import { describe, expect, it } from "vitest";

import {
  buildTournamentOptions,
  resolveTournamentSelectability,
  summarizeEventEntries,
  sumSelectedEntryFees,
  validateTournamentSelection,
  type EventSelectableTournament,
} from "@/lib/registration/eventEntries";

const NOW = new Date("2026-06-01T12:00:00.000Z");

function tournament(over: Partial<EventSelectableTournament> = {}): EventSelectableTournament {
  return {
    tournament_id: over.tournament_id ?? "11111111-1111-4111-8111-111111111111",
    name: "Under 12",
    slug: "under-12",
    token: "a".repeat(32),
    capacity: null,
    waitlist_enabled: false,
    opens_at: null,
    closes_at: null,
    entry_fee: 500,
    currency: "INR",
    consumed: 0,
    waiting: 0,
    full: false,
    ...over,
  };
}

describe("resolveTournamentSelectability", () => {
  it("is open with no capacity limit", () => {
    expect(resolveTournamentSelectability(tournament(), NOW)).toBe("open");
  });

  it("is open while seats remain", () => {
    expect(resolveTournamentSelectability(tournament({ capacity: 10, consumed: 9 }), NOW)).toBe(
      "open",
    );
  });

  it("offers the waiting list when full and the waiting list is enabled", () => {
    expect(
      resolveTournamentSelectability(
        tournament({ capacity: 10, consumed: 10, waitlist_enabled: true }),
        NOW,
      ),
    ).toBe("waitlist");
  });

  it("is full when there is no waiting list", () => {
    expect(
      resolveTournamentSelectability(
        tournament({ capacity: 10, consumed: 10, waitlist_enabled: false }),
        NOW,
      ),
    ).toBe("full");
  });

  it("respects the tournament's own registration window", () => {
    expect(
      resolveTournamentSelectability(tournament({ opens_at: "2026-07-01T00:00:00Z" }), NOW),
    ).toBe("not_open_yet");
    expect(
      resolveTournamentSelectability(tournament({ closes_at: "2026-05-01T00:00:00Z" }), NOW),
    ).toBe("closed");
  });
});

describe("buildTournamentOptions", () => {
  it("marks open and waitlisted rows selectable and blocked rows not", () => {
    const options = buildTournamentOptions(
      [
        tournament({ tournament_id: "a" }),
        tournament({ tournament_id: "b", capacity: 2, consumed: 2, waitlist_enabled: true }),
        tournament({ tournament_id: "c", capacity: 2, consumed: 2 }),
        tournament({ tournament_id: "d", closes_at: "2026-05-01T00:00:00Z" }),
      ],
      NOW,
    );

    expect(options.map((option) => option.selectability)).toEqual([
      "open",
      "waitlist",
      "full",
      "closed",
    ]);
    expect(options.map((option) => option.selectable)).toEqual([true, true, false, false]);
  });

  it("reports remaining seats, never negative", () => {
    const [unlimited, oversubscribed] = buildTournamentOptions(
      [
        tournament({ tournament_id: "a" }),
        tournament({ tournament_id: "b", capacity: 2, consumed: 5 }),
      ],
      NOW,
    );
    expect(unlimited!.availableSeats).toBeNull();
    expect(oversubscribed!.availableSeats).toBe(0);
  });
});

describe("validateTournamentSelection", () => {
  const options = buildTournamentOptions(
    [
      tournament({ tournament_id: "a" }),
      tournament({ tournament_id: "b" }),
      tournament({ tournament_id: "c", capacity: 1, consumed: 1 }),
    ],
    NOW,
  );

  it("requires at least one tournament", () => {
    const result = validateTournamentSelection(options, []);
    expect(result.ok).toBe(false);
    expect(result.tournamentIds).toEqual([]);
  });

  it("accepts several tournaments and de-duplicates", () => {
    const result = validateTournamentSelection(options, ["b", "a", "b"]);
    expect(result.ok).toBe(true);
    // Order follows the presented options, not the click order.
    expect(result.tournamentIds).toEqual(["a", "b"]);
  });

  it("rejects a tournament that is not part of the event", () => {
    const result = validateTournamentSelection(options, ["a", "zzz"]);
    expect(result.ok).toBe(false);
    expect(result.issues).toEqual([
      {
        tournamentId: "zzz",
        code: "UNKNOWN",
        message: "That tournament is not part of this event.",
      },
    ]);
  });

  it("rejects a full tournament with no waiting list", () => {
    const result = validateTournamentSelection(options, ["c"]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.code).toBe("NOT_SELECTABLE");
  });
});

describe("sumSelectedEntryFees", () => {
  const options = buildTournamentOptions(
    [
      tournament({ tournament_id: "a", entry_fee: 500 }),
      tournament({ tournament_id: "b", entry_fee: 300 }),
      tournament({ tournament_id: "c", entry_fee: 20, currency: "EUR" }),
    ],
    NOW,
  );

  it("sums the selected rows only", () => {
    expect(sumSelectedEntryFees(options, ["a", "b"])).toEqual({
      amount: 800,
      currency: "INR",
      mixedCurrency: false,
    });
  });

  it("reports a mixed-currency selection instead of silently summing", () => {
    expect(sumSelectedEntryFees(options, ["a", "c"]).mixedCurrency).toBe(true);
  });

  it("falls back to a currency when nothing is selected", () => {
    expect(sumSelectedEntryFees(options, [])).toEqual({
      amount: 0,
      currency: "INR",
      mixedCurrency: false,
    });
  });
});

describe("summarizeEventEntries", () => {
  it("splits confirmed seats from waiting-list entries", () => {
    expect(
      summarizeEventEntries([
        {
          registration_id: "1",
          tournament_id: "a",
          name: "Under 12",
          slug: "u12",
          status: "pending",
          reference: "AAAA1111",
          public_token: "t1",
        },
        {
          registration_id: "2",
          tournament_id: "b",
          name: "Open",
          slug: "open",
          status: "waitlisted",
          reference: "BBBB2222",
          public_token: "t2",
        },
      ]),
    ).toEqual({ total: 2, confirmedSeats: 1, waitlisted: 1 });
  });
});
