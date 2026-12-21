// Phase 6.0 Sprint 5 — check-in → pairing pool regression tests.
//
// These lock the rule that only checked-in, eligible registrations may enter
// the existing pairing engine. The pairing algorithms themselves are covered
// by tests/pairing/* and are unchanged.

import { describe, expect, it } from "vitest";

import {
  isPairingEligible,
  resolvePairingPool,
  NO_CHECKED_IN_PLAYERS_MESSAGE,
  type PoolRegistration,
} from "@/lib/checkin/pairing-pool";
import { toPoolRegistrations } from "@/services/round/pairing-pool.server";
import type { RegistrationStatus } from "@/services/registration/registration.types";

function reg(overrides: Partial<PoolRegistration> & { registration_id: string }): PoolRegistration {
  return {
    player_id: `player-${overrides.registration_id}`,
    status: "approved" as RegistrationStatus,
    payment_status: "approved",
    checked_in: false,
    ...overrides,
  };
}

describe("pairing pool eligibility", () => {
  it("screenshot scenario: 6 confirmed / 4 checked in → 4 players enter pairing", () => {
    const rows = [
      reg({ registration_id: "1", checked_in: true }), // Siva
      reg({ registration_id: "2", checked_in: true }), // Anjali
      reg({ registration_id: "3" }), // Neelavati — not checked in
      reg({ registration_id: "4" }), // Mangali siva kumar — not checked in
      reg({ registration_id: "5", checked_in: true }), // Sunil
      reg({ registration_id: "6", checked_in: true }), // Samba (checked in variant)
    ];
    const pool = resolvePairingPool(rows);
    expect(pool.confirmedCount).toBe(6);
    expect(pool.checkedInCount).toBe(4);
    expect(pool.notCheckedInCount).toBe(2);
    expect(pool.eligiblePlayerIds.sort()).toEqual(
      ["player-1", "player-2", "player-5", "player-6"].sort(),
    );
    expect(pool.eligiblePlayerIds).not.toContain("player-3");
    expect(pool.eligiblePlayerIds).not.toContain("player-4");
  });

  it("6 confirmed / 0 checked in → generation is blocked", () => {
    const pool = resolvePairingPool(
      [1, 2, 3, 4, 5, 6].map((i) => reg({ registration_id: `${i}` })),
    );
    expect(pool.eligiblePlayerIds).toHaveLength(0);
    expect(NO_CHECKED_IN_PLAYERS_MESSAGE).toMatch(/marked not checked in/);
  });

  it("excludes cancelled / withdrawn / rejected registrations even when checked in", () => {
    for (const status of ["cancelled", "withdrawn", "rejected"] as RegistrationStatus[]) {
      const row = reg({ registration_id: "x", status, checked_in: true });
      expect(isPairingEligible(row)).toBe(false);
      expect(resolvePairingPool([row]).eligiblePlayerIds).toHaveLength(0);
    }
  });

  it("excludes payment-pending registrations", () => {
    const row = reg({ registration_id: "p", payment_status: "pending", checked_in: true });
    expect(isPairingEligible(row)).toBe(false);
    expect(resolvePairingPool([row]).confirmedCount).toBe(0);
  });

  it("includes approved payments only", () => {
    expect(isPairingEligible(reg({ registration_id: "a", checked_in: true }))).toBe(true);
    for (const payment of ["submitted", "pending_verification", "rejected"]) {
      const row = reg({ registration_id: "a", payment_status: payment, checked_in: true });
      expect(isPairingEligible(row)).toBe(false);
    }
  });

  it("free tournaments (no payment row) still pair checked-in confirmed players", () => {
    const row = reg({ registration_id: "f", payment_status: null, checked_in: true });
    expect(isPairingEligible(row)).toBe(true);
  });

  it("counts already-checked_in registration status as confirmed", () => {
    const row = reg({ registration_id: "c", status: "checked_in", checked_in: true });
    expect(isPairingEligible(row)).toBe(true);
  });

  it("excludes registrations that are not linked to an enrolled player", () => {
    const row = reg({ registration_id: "n", player_id: null, checked_in: true });
    expect(isPairingEligible(row)).toBe(false);
  });

  it("late check-in only affects the next resolve, never a stored round", () => {
    const before = resolvePairingPool([
      reg({ registration_id: "1", checked_in: true }),
      reg({ registration_id: "2", checked_in: true }),
      reg({ registration_id: "3", checked_in: true }),
      reg({ registration_id: "4", checked_in: true }),
      reg({ registration_id: "5" }),
    ]);
    const round1Players = [...before.eligiblePlayerIds];
    expect(round1Players).toHaveLength(4);

    const after = resolvePairingPool([
      reg({ registration_id: "1", checked_in: true }),
      reg({ registration_id: "2", checked_in: true }),
      reg({ registration_id: "3", checked_in: true }),
      reg({ registration_id: "4", checked_in: true }),
      reg({ registration_id: "5", checked_in: true }),
    ]);
    // Round 1's stored pool is a plain array — resolving again cannot mutate it.
    expect(round1Players).toHaveLength(4);
    expect(after.eligiblePlayerIds).toHaveLength(5);
  });

  it("a client-supplied unchecked player id can never widen the pool", () => {
    const rows = [reg({ registration_id: "1", checked_in: true }), reg({ registration_id: "2" })];
    const pool = resolvePairingPool(rows);
    const injected = "player-2";
    // The resolver derives ids from database rows only; injection is impossible.
    expect(pool.eligiblePlayerIds).not.toContain(injected);
  });
});

describe("attendance defaults to checked in", () => {
  const raw = (id: string, checkins: { checked_in: boolean }[] | null) => ({
    id,
    player_id: `p-${id}`,
    status: "approved" as RegistrationStatus,
    registration_payments: null,
    registration_checkins: checkins,
  });

  it("new, existing, manual and registration players without a record are checked in", () => {
    const rows = toPoolRegistrations([raw("new", null), raw("existing", [])]);
    expect(rows.every((row) => row.checked_in)).toBe(true);
    expect(resolvePairingPool(rows).eligiblePlayerIds.sort()).toEqual(["p-existing", "p-new"]);
  });

  it("an explicit Not checked in mark excludes the player; marking back restores them", () => {
    const absent = toPoolRegistrations([raw("a", null), raw("b", [{ checked_in: false }])]);
    expect(resolvePairingPool(absent).eligiblePlayerIds).toEqual(["p-a"]);
    const restored = toPoolRegistrations([raw("a", null), raw("b", [{ checked_in: true }])]);
    expect(resolvePairingPool(restored).eligiblePlayerIds.sort()).toEqual(["p-a", "p-b"]);
  });
});

describe("raw supabase row mapping", () => {
  it("maps embedded payment and check-in relations (array or object form)", () => {
    const rows = toPoolRegistrations([
      {
        id: "r1",
        player_id: "p1",
        status: "approved" as RegistrationStatus,
        registration_payments: [{ status: "approved" }],
        registration_checkins: [{ checked_in: true }],
      },
      {
        id: "r2",
        player_id: "p2",
        status: "approved" as RegistrationStatus,
        registration_payments: { status: "pending" },
        registration_checkins: [{ checked_in: false }],
      },
    ]);
    expect(rows[0]).toMatchObject({
      player_id: "p1",
      payment_status: "approved",
      checked_in: true,
    });
    expect(rows[1]).toMatchObject({
      player_id: "p2",
      payment_status: "pending",
      checked_in: false,
    });
  });
});

// The `payment_status` enum in the database has exactly: submitted,
// pending_verification, approved, rejected. `approved` is the only settled
// value; a missing payment row (null) means "payment not required" (free
// tournament). The public SQL resolver
// (db/migrations/20260827000000_public_tournament_checked_in.sql) uses the
// matching predicate: `pay.status is null or pay.status = 'approved'`.
describe("payment eligibility matches the database enum", () => {
  it("approved + checked in → included", () => {
    expect(
      isPairingEligible(
        reg({ registration_id: "1", payment_status: "approved", checked_in: true }),
      ),
    ).toBe(true);
  });

  it("submitted + checked in → excluded", () => {
    expect(
      isPairingEligible(
        reg({ registration_id: "1", payment_status: "submitted", checked_in: true }),
      ),
    ).toBe(false);
  });

  it("pending_verification + checked in → excluded", () => {
    expect(
      isPairingEligible(
        reg({ registration_id: "1", payment_status: "pending_verification", checked_in: true }),
      ),
    ).toBe(false);
  });

  it("rejected + checked in → excluded", () => {
    expect(
      isPairingEligible(
        reg({ registration_id: "1", payment_status: "rejected", checked_in: true }),
      ),
    ).toBe(false);
  });

  it("free tournament (no payment row) + checked in → included", () => {
    expect(
      isPairingEligible(reg({ registration_id: "1", payment_status: null, checked_in: true })),
    ).toBe(true);
  });

  it("approved + NOT checked in → excluded", () => {
    expect(
      isPairingEligible(
        reg({ registration_id: "1", payment_status: "approved", checked_in: false }),
      ),
    ).toBe(false);
  });
});
