// Phase 3 fix — the public event registration page must always reach a
// definite state: loading, ready, fallback, or a readable unavailable state.
//
// These cover the classification contract (why a read failed) and the
// selectability contract for events with 2 / 1 / 0 eligible tournaments.

import { describe, expect, it } from "vitest";

import {
  classifyRpcError,
  describeEventRegistrationFailure,
  encodeEventFailure,
} from "@/services/registration/publicEventRegistration.diagnostics";
import {
  buildTournamentOptions,
  validateTournamentSelection,
  type EventSelectableTournament,
} from "@/lib/registration/eventEntries";

function tournament(over: Partial<EventSelectableTournament> = {}): EventSelectableTournament {
  return {
    tournament_id: over.tournament_id ?? "11111111-1111-4111-8111-111111111111",
    name: "Under 1600",
    slug: "under-1600",
    token: "abcdef0123456789",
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

describe("event registration failure classification", () => {
  it("treats a missing SECURITY DEFINER function as a not-available-yet state", () => {
    expect(classifyRpcError({ code: "PGRST202", message: "Could not find the function" })).toBe(
      "RPC_MISSING",
    );
    const failure = describeEventRegistrationFailure(new Error(encodeEventFailure("RPC_MISSING")));
    expect(failure.code).toBe("RPC_MISSING");
    expect(failure.title).toBe("Event registration is not available yet");
    expect(failure.canFallBack).toBe(true);
  });

  it("reports a misconfigured service without leaking database detail", () => {
    expect(classifyRpcError({ message: "Invalid API key" })).toBe("CONFIG_MISSING");
    const failure = describeEventRegistrationFailure(
      new Error(encodeEventFailure("CONFIG_MISSING")),
    );
    expect(failure.canFallBack).toBe(false);
    expect(failure.description).not.toMatch(/api key/i);
  });

  it("falls back to a generic, non-empty message for unknown errors", () => {
    const failure = describeEventRegistrationFailure(new Error("boom"));
    expect(failure.code).toBe("UNKNOWN");
    expect(failure.description.length).toBeGreaterThan(10);
  });

  it("recognises an unknown event", () => {
    expect(
      describeEventRegistrationFailure(
        new Error('No public event registration found for "men-champion-ship".'),
      ).code,
    ).toBe("NOT_FOUND");
  });
});

describe("eligible tournaments of an event", () => {
  it("offers both tournaments of a two-tournament event with fee and availability", () => {
    const options = buildTournamentOptions([
      tournament({ tournament_id: "a", name: "Open", capacity: 40, consumed: 10 }),
      tournament({ tournament_id: "b", name: "Under 1600", capacity: null, entry_fee: 300 }),
    ]);
    expect(options.map((o) => o.selectability)).toEqual(["open", "open"]);
    expect(options[0]!.availableSeats).toBe(30);
    expect(options[1]!.availableSeats).toBeNull();
    expect(options[1]!.entry_fee).toBe(300);
    expect(validateTournamentSelection(options, ["a", "b"]).ok).toBe(true);
  });

  it("works for a single-tournament event", () => {
    const options = buildTournamentOptions([tournament({ tournament_id: "a" })]);
    expect(options).toHaveLength(1);
    expect(validateTournamentSelection(options, ["a"]).ok).toBe(true);
  });

  it("marks an event with no eligible tournament as unselectable", () => {
    const options = buildTournamentOptions([
      tournament({ tournament_id: "a", capacity: 10, consumed: 10 }),
      tournament({ tournament_id: "b", closes_at: "2000-01-01T00:00:00.000Z" }),
    ]);
    expect(options.some((o) => o.selectable)).toBe(false);
    expect(validateTournamentSelection(options, ["a"]).ok).toBe(false);
  });
});
