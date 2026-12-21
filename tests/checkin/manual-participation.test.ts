import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { loadPairingPool } from "@/services/round/pairing-pool.server";

function fakeClient(rows: unknown[]) {
  const builder = {
    select: () => builder,
    eq: async () => ({ data: rows, error: null }),
  };
  return { from: () => builder } as never;
}

const row = (id: string, source: string, checked: boolean) => ({
  id,
  player_id: `p-${id}`,
  status: "approved",
  source,
  registration_payments: null,
  registration_checkins: { checked_in: checked },
});

describe("manually added players participate in check-in", () => {
  it("gates organizer-only tournaments with players present by default", async () => {
    const pool = await loadPairingPool(fakeClient([row("a", "organizer", false)]), "t");
    expect(pool.usesCheckIn).toBe(true);
    expect(pool.eligiblePlayerIds).toEqual([]);
  });

  it("gates manual players like everyone else in registration tournaments", async () => {
    const pool = await loadPairingPool(
      fakeClient([
        row("a", "public", true),
        row("b", "organizer", true),
        row("c", "organizer", false),
      ]),
      "t",
    );
    expect(pool.usesCheckIn).toBe(true);
    expect(pool.eligiblePlayerIds.sort()).toEqual(["p-a", "p-b"]);
  });

  it("migration numbers every enrolment through the existing allocator, once", () => {
    const sql = readFileSync(
      "db/migrations/20260888000000_manual_tournament_participation.sql",
      "utf8",
    );
    expect(sql).toContain("perform public.registration_allocate_number(created)");
    expect(sql).toContain("deferrable initially deferred");
    expect(sql).toMatch(/where not exists \(\s*select 1 from public\.registrations r/);
    expect(sql).not.toMatch(/alter table public\.players/);
  });
});
