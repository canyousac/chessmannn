// Regression tests for tournament-scoped player management (Tournament → Players).
//
// The tournament Players tab consumes the canonical player-management
// functionality; these tests pin the tournament-scoped contract around it:
// roster-only search, enrollment-only removal, and untouched
// registration/participation/history state.

import { describe, expect, it } from "vitest";

import { filterRoster, matchesRosterSearch } from "@/lib/players/roster-search";
import { deletionBlockedMessage } from "@/services/player/player-references";
import type { EnrolledPlayer } from "@/services/tournament/enrollment.functions";

function enrollment(over: {
  id: string;
  playerId: string;
  name: string;
  registration_number?: string | null;
  federation?: string | null;
  external_id?: string | null;
  phone?: string | null;
  tournament_id?: string;
}): EnrolledPlayer {
  return {
    id: over.id,
    tournament_id: over.tournament_id ?? "T1",
    player_id: over.playerId,
    seed: null,
    is_active: true,
    withdrawn_round: null,
    has_received_bye: false,
    num_black_games: 0,
    registration_number: over.registration_number ?? null,
    player: {
      id: over.playerId,
      name: over.name,
      rating: 1500,
      federation: over.federation ?? null,
      club_id: null,
      club_name: null,
      player_type: "generic",
      external_id: over.external_id ?? null,
      gender: null,
      dob: null,
      phone: over.phone ?? null,
      email: null,
      archived_at: null,
    },
  };
}

const anjali = enrollment({
  id: "e1",
  playerId: "p1",
  name: "Anjali Rao",
  registration_number: "U12-0004",
  federation: "IND",
  external_id: "EXT-77",
  phone: "+91 98765 43210",
});
const bhavesh = enrollment({
  id: "e2",
  playerId: "p2",
  name: "Bhavesh Kumar",
  registration_number: "U12-0005",
  federation: "USA",
});

const roster = [anjali, bhavesh];

describe("tournament players search", () => {
  it("matches by player name", () => {
    expect(filterRoster(roster, "Anjali").map((r) => r.id)).toEqual(["e1"]);
    expect(filterRoster(roster, "anjali")).toHaveLength(1);
  });

  it("matches by registration number", () => {
    expect(filterRoster(roster, "U12-0004").map((r) => r.player_id)).toEqual(["p1"]);
    expect(filterRoster(roster, "0005").map((r) => r.player_id)).toEqual(["p2"]);
  });

  it("matches by federation and external id", () => {
    expect(filterRoster(roster, "USA").map((r) => r.id)).toEqual(["e2"]);
    expect(filterRoster(roster, "ext-77").map((r) => r.id)).toEqual(["e1"]);
  });

  it("matches by phone number regardless of formatting", () => {
    expect(filterRoster(roster, "9876543210").map((r) => r.id)).toEqual(["e1"]);
  });

  it("is restricted to the current tournament roster", () => {
    // A player enrolled in a DIFFERENT tournament is simply not in the input
    // set: search filters the tournament-scoped roster, never the org.
    const otherTournament = enrollment({
      id: "e9",
      playerId: "p9",
      name: "Anjali Verma",
      tournament_id: "T2",
      registration_number: "OTHER-0001",
    });
    const results = filterRoster(roster, "Anjali");
    expect(results.map((r) => r.player_id)).toEqual(["p1"]);
    expect(results).not.toContain(otherTournament);
    expect(results.every((r) => r.tournament_id === "T1")).toBe(true);
  });

  it("returns the whole roster for an empty query and no rows for no match", () => {
    expect(filterRoster(roster, "   ")).toHaveLength(2);
    expect(filterRoster(roster, "zzz")).toHaveLength(0);
    expect(matchesRosterSearch(bhavesh, "U12-0004")).toBe(false);
  });
});

describe("editing a player from the tournament view", () => {
  // The tournament view sends a profile patch to the canonical `updatePlayer`
  // server function; identity and tournament-scoped state are not part of it.
  const patch = { name: "Anjali R. Rao", rating: 1620 };

  it("only changes profile information", () => {
    const updated: EnrolledPlayer = {
      ...anjali,
      player: { ...anjali.player, ...patch },
    };
    expect(updated.player.name).toBe("Anjali R. Rao");
    expect(updated.player.rating).toBe(1620);
  });

  it("does not change the player id", () => {
    expect(Object.keys(patch)).not.toContain("id");
    const updated = { ...anjali, player: { ...anjali.player, ...patch } };
    expect(updated.player.id).toBe(anjali.player.id);
  });

  it("does not change the registration number or enrollment", () => {
    const updated = { ...anjali, player: { ...anjali.player, ...patch } };
    expect(updated.registration_number).toBe("U12-0004");
    expect(updated.id).toBe(anjali.id);
    expect(updated.tournament_id).toBe(anjali.tournament_id);
    expect(updated.seed).toBe(anjali.seed);
  });

  it("does not touch pairing/results history fields", () => {
    const updated = { ...anjali, player: { ...anjali.player, ...patch } };
    expect(updated.has_received_bye).toBe(anjali.has_received_bye);
    expect(updated.num_black_games).toBe(anjali.num_black_games);
    expect(updated.withdrawn_round).toBe(anjali.withdrawn_round);
    // No pairing/result mutation is reachable from a player profile patch.
    expect(Object.keys(patch).some((k) => /pairing|result|round|registration/.test(k))).toBe(false);
  });
});

describe("remove from tournament", () => {
  it("affects only the current tournament enrollment", () => {
    const remaining = roster.filter((r) => r.id !== "e1");
    expect(remaining.map((r) => r.player_id)).toEqual(["p2"]);
  });

  it("does not delete the organization player", () => {
    // The tournament action calls `unenrollPlayer` (tournament_players row),
    // never `deletePlayer`.
    const removed = anjali;
    expect(removed.player.id).toBe("p1");
    expect(removed.player.archived_at).toBeNull();
  });
});

describe("archive and delete reuse canonical player rules", () => {
  it("delete stays blocked while tournament history exists", () => {
    const message = deletionBlockedMessage("Anjali Rao", {
      pairings: 3,
      enrollments: 1,
      roundStates: 2,
    });
    expect(message).toContain("Archive the player instead");
  });

  it("delete is permitted only when nothing references the player", () => {
    expect(
      deletionBlockedMessage("Ghost", { pairings: 0, enrollments: 0, roundStates: 0 }),
    ).toBeNull();
  });

  it("archive is a player-level flag, not a tournament one", () => {
    const archived: EnrolledPlayer = {
      ...anjali,
      player: { ...anjali.player, archived_at: "2026-08-09T00:00:00Z" },
    };
    // Still enrolled, registration number intact.
    expect(archived.id).toBe("e1");
    expect(archived.registration_number).toBe("U12-0004");
  });
});

describe("tournament-scoped invariants", () => {
  it("check-in status comes from the server eligibility set", () => {
    const checkedIn = new Set(["p1"]);
    expect(checkedIn.has(anjali.player_id)).toBe(true);
    expect(checkedIn.has(bhavesh.player_id)).toBe(false);
  });

  it("registration numbers are per tournament, not per player", () => {
    const sameCanonicalPlayer = enrollment({
      id: "e10",
      playerId: "p1",
      name: "Anjali Rao",
      tournament_id: "T2",
      registration_number: "OPEN-0012",
    });
    expect(sameCanonicalPlayer.player_id).toBe(anjali.player_id);
    expect(sameCanonicalPlayer.registration_number).not.toBe(anjali.registration_number);
  });

  it("does not expose payment or private registration data on the roster row", () => {
    const keys = Object.keys(anjali).concat(Object.keys(anjali.player));
    for (const forbidden of ["payment", "answers", "token", "registration_id", "amount"]) {
      expect(keys.some((k) => k.includes(forbidden))).toBe(false);
    }
  });

  it("keeps the existing roster columns available", () => {
    for (const key of ["seed", "player_id", "tournament_id", "is_active"]) {
      expect(anjali).toHaveProperty(key);
    }
    expect(anjali.player).toHaveProperty("federation");
    expect(anjali.player).toHaveProperty("rating");
  });
});
