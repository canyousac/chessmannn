import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("public participant boundary", () => {
  const sql = readFileSync(
    "db/migrations/20260930000000_public_checked_in_default_present.sql",
    "utf8",
  );

  it("treats players without a check-in record as present", () => {
    expect(sql).toContain("left join public.registration_checkins c");
    expect(sql).toContain("c.checked_in is distinct from false");
    expect(sql).not.toContain("c.checked_in = true");
  });

  it("keeps the anon grant and player_id-only projection", () => {
    expect(sql).toContain("returns table (player_id uuid)");
    expect(sql).toContain("to anon");
  });
});
