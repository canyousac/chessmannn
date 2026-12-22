// Event public registration entry point.
//
// The public event page must lead to the EVENT-level registration page (not to
// one tournament), and the selection engine must stay the single source of
// truth for eligibility, totals and Continue enablement.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  buildTournamentOptions,
  sumSelectedEntryFees,
  validateTournamentSelection,
  type EventSelectableTournament,
} from "@/lib/registration/eventEntries";
import { eventRegistrationPath, publicEventPath } from "@/lib/registration/public-link";

function tournament(over: Partial<EventSelectableTournament> = {}): EventSelectableTournament {
  return {
    tournament_id: "11111111-1111-4111-8111-111111111111",
    name: "Blitz Open",
    slug: "blitz-open",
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

describe("event registration entry point", () => {
  const source = readFileSync("src/routes/event.$slug.tsx", "utf8");
  const admin = readFileSync("src/routes/_authenticated/events.$id.tsx", "utf8");
  const wrapper = readFileSync("src/components/events/EventRegistrationLinkActions.tsx", "utf8");
  const control = readFileSync("src/components/tournaments/SharePublicPageButton.tsx", "utf8");
  const shareCard = readFileSync("src/components/tournaments/ShareCard.tsx", "utf8");

  it("shows the event-level Register CTA only from authoritative availability", () => {
    expect(source).toContain('usePublicListingRegistration("event", slug)');
    expect(source).toContain('to="/register/event/$slug"');
    expect(source).toMatch(/registration\.data\?\.available\s*&&\s*registration\.data\.href/);
    expect(source).not.toContain("Register for this event");
  });

  it("still shows event information and sections publicly", () => {
    expect(source).toContain("event.name");
    expect(source).toContain("Tournaments");
    expect(source).toContain("View results");
  });

  it("exposes copy/open registration link actions on the admin event page", () => {
    expect(admin).toContain("EventRegistrationLinkActions");
    expect(wrapper).toContain("SharePublicPageButton");
    expect(wrapper).toContain("registration={{");
    expect(shareCard).toContain("Copy link");
    expect(control).toContain("Open public form");
    expect(control).toContain("Close registrations");
    expect(control).toContain("Registration link copied");
    expect(control).toContain("navigator.clipboard.writeText");
  });

  it("builds the event registration URL from the shared helper and current origin", () => {
    expect(eventRegistrationPath("men-champion-ship")).toBe("/register/event/men-champion-ship");
    expect(publicEventPath("men-champion-ship")).toBe("/event/men-champion-ship");
    expect(wrapper).toContain("eventRegistrationPath");
    expect(control).toContain("absolutePublicUrl");
    expect(control).not.toContain("http://");
    expect(control).not.toContain("lovable.app");
  });

  it("does not expose organizer-only surfaces", () => {
    for (const forbidden of [
      "/tournaments/$slug/registration",
      "registration-center",
      "WorkspaceSidebar",
      "audit",
    ]) {
      expect(source).not.toContain(forbidden);
    }
  });
});

describe("event tournament selection", () => {
  const options = buildTournamentOptions([
    tournament({ tournament_id: "a1111111-1111-4111-8111-111111111111", name: "Blitz Open" }),
    tournament({
      tournament_id: "b1111111-1111-4111-8111-111111111111",
      name: "Rapid Open",
      entry_fee: 300,
      closes_at: "2000-01-01T00:00:00.000Z",
    }),
    tournament({
      tournament_id: "c1111111-1111-4111-8111-111111111111",
      name: "Classical Open",
      entry_fee: 1000,
    }),
  ]);

  it("offers only eligible tournaments for selection", () => {
    expect(options.map((o) => o.selectable)).toEqual([true, false, true]);
    expect(options[1]!.selectability).toBe("closed");
  });

  it("accepts a single selection", () => {
    const result = validateTournamentSelection(options, [options[0]!.tournament_id]);
    expect(result.ok).toBe(true);
    expect(result.tournamentIds).toHaveLength(1);
  });

  it("accepts multiple selections and totals their fees", () => {
    const ids = [options[0]!.tournament_id, options[2]!.tournament_id];
    expect(validateTournamentSelection(options, ids).ok).toBe(true);
    const total = sumSelectedEntryFees(options, ids);
    expect(total.amount).toBe(1500);
    expect(total.mixedCurrency).toBe(false);
  });

  it("blocks an empty selection (Continue stays disabled)", () => {
    expect(validateTournamentSelection(options, []).ok).toBe(false);
  });

  it("rejects a tournament outside the event and a closed one", () => {
    const foreign = validateTournamentSelection(options, ["d1111111-1111-4111-8111-111111111111"]);
    expect(foreign.ok).toBe(false);
    expect(foreign.issues[0]!.code).toBe("UNKNOWN");

    const closed = validateTournamentSelection(options, [options[1]!.tournament_id]);
    expect(closed.ok).toBe(false);
    expect(closed.issues[0]!.code).toBe("NOT_SELECTABLE");
  });

  it("skips payment when every selected tournament is free", () => {
    const free = buildTournamentOptions([
      tournament({ tournament_id: "e1111111-1111-4111-8111-111111111111", entry_fee: 0 }),
    ]);
    expect(sumSelectedEntryFees(free, [free[0]!.tournament_id]).amount).toBe(0);
  });
});
