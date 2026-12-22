import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  resolve(process.cwd(), "db/migrations/20261222000000_public_discovery_lifecycle_fix.sql"),
  "utf8",
);

describe("public discovery eligibility migration", () => {
  it("does not gate tournament listings on the organization kind", () => {
    expect(migration).not.toMatch(/o\.kind::text\s*=\s*'academy'/);
  });

  it("joins the organizer from the target's own organization", () => {
    expect(migration).toMatch(/join public\.organizations o on o\.id = t\.organization_id/);
    expect(migration).toMatch(/join public\.organizations o on o\.id = e\.organization_id/);
  });

  it("keeps discovery to active and upcoming lifecycles", () => {
    expect(migration).toMatch(/t\.status::text in \('registration','running'\)/);
    expect(migration).toMatch(/e\.status::text in \('published','running'\)/);
  });

  it("keeps publication approval, scheduling and display-window checks", () => {
    expect(migration).toMatch(/s\.status = 'approved'/);
    expect(migration).toMatch(/s\.publication_state in \('published','scheduled'\)/);
    expect(migration).toMatch(/s\.display_from is null or s\.display_from <= now\(\)/);
    expect(migration).toMatch(/s\.display_until is null or now\(\) < s\.display_until/);
  });

  it("searches organizer names as well as listing names", () => {
    expect(migration).toMatch(/t\.name ilike '%' \|\| _search \|\| '%' or o\.name ilike/);
    expect(migration).toMatch(/e\.name ilike '%' \|\| _search \|\| '%' or o\.name ilike/);
  });
});
