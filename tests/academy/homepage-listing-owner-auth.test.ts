import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL(
    "../../db/migrations/20261221120000_homepage_listing_owner_authorization.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("homepage listing owner authorization migration", () => {
  it("derives the academy from the tournament and recognizes its stored owner", () => {
    expect(migration).toMatch(/_tournament_id uuid\)/);
    expect(migration).toMatch(/select t\.organization_id, o\.owner_id/i);
    expect(migration).toMatch(/_owner_id is distinct from auth\.uid\(\)/i);
    expect(migration).not.toMatch(/_academy_id uuid\s*,\s*_tournament_id uuid/i);
  });

  it("requires active membership and preserves role authorization for non-owners", () => {
    expect(migration).toMatch(/m\.status = 'active'/i);
    expect(migration).toMatch(/_membership_role not in \('owner', 'admin', 'member'\)/i);
    expect(migration).toMatch(/public\.organizations/i);
  });

  it("keeps active submissions unique and maps duplicate attempts distinctly", () => {
    expect(migration).toMatch(
      /on conflict \(tournament_id\) where status in \('pending','changes_requested','approved'\) do nothing/i,
    );
    expect(migration).toMatch(/message = 'active_submission_exists'/i);
  });
});
