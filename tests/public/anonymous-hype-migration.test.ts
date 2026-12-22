import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  resolve(process.cwd(), "db/migrations/20261224000000_anonymous_listing_hypes.sql"),
  "utf8",
);
const serverModule = readFileSync(
  resolve(process.cwd(), "src/services/public/guestHype.server.ts"),
  "utf8",
);
const functionsModule = readFileSync(
  resolve(process.cwd(), "src/services/public/listingHypes.functions.ts"),
  "utf8",
);

describe("anonymous Join the Hype migration", () => {
  it("stores guest hypes in a service-role-only table with one hype per visitor and listing", () => {
    expect(migration).toMatch(/create table if not exists public\.listing_guest_hypes/);
    expect(migration).toMatch(/listing_type in \('event', 'tournament'\)/);
    expect(migration).toMatch(/visitor_key ~ '\^\[0-9a-f\]\{64\}\$'/);
    expect(migration).toMatch(/unique \(listing_type, listing_id, visitor_key\)/);
    expect(migration).toMatch(/alter table public\.listing_guest_hypes enable row level security/);
    expect(migration).toMatch(
      /revoke all on table public\.listing_guest_hypes from public, anon, authenticated/,
    );
    expect(migration).toMatch(/grant all on table public\.listing_guest_hypes to service_role/);
    expect(migration).not.toMatch(
      /grant (select|insert|update|delete|all) on table public\.listing_guest_hypes to (anon|authenticated)/,
    );
  });

  it("keeps guest writes server-only and validates eligibility, duplicates and rate limits", () => {
    expect(migration).toMatch(/create or replace function public\.add_listing_guest_hype/);
    expect(migration).toMatch(
      /if not public\.listing_hype_target_is_public\(_listing_type, _listing_id\)/,
    );
    expect(migration).toMatch(/pg_advisory_xact_lock/);
    expect(migration).toMatch(/constraint listing_guest_hypes_one_per_visitor do nothing/);
    expect(migration).toMatch(/interval '10 minutes'/);
    expect(migration).toMatch(/raise exception 'rate_limited'/);
    expect(migration).toMatch(
      /revoke all on function public\.add_listing_guest_hype\(text, uuid, text, text\)\s+from public, anon, authenticated/,
    );
    expect(migration).toMatch(
      /grant execute on function public\.add_listing_guest_hype\(text, uuid, text, text\)\s+to service_role/,
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.add_listing_guest_hype\(text, uuid, text, text\)\s+to (anon|authenticated)/,
    );
  });

  it("exposes guest viewer state only to the service role and sums both hype sources", () => {
    expect(migration).toMatch(/create or replace function public\.listing_guest_hype_viewer/);
    expect(migration).toMatch(
      /grant execute on function public\.listing_guest_hype_viewer\(text, uuid\[\], uuid\[\]\)\s+to service_role/,
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.listing_guest_hype_viewer\(text, uuid\[\], uuid\[\]\)\s+to (anon|authenticated)/,
    );
    expect(migration).toMatch(
      /from public\.listing_guest_hypes h\s+where h\.listing_type = _listing_type/,
    );
    expect(migration).toMatch(
      /from public\.listing_guest_hypes h\s+group by h\.listing_type, h\.listing_id/,
    );
    expect(migration).toMatch(/sum\(combined\.hype_count\)::bigint as hype_count/);
    expect(migration).toMatch(
      /grant execute on function public\.listing_hype_states\(text, uuid\[\]\) to anon, authenticated/,
    );
  });

  it("identifies visitors from an HttpOnly cookie and never exposes the service-role key to the browser", () => {
    expect(serverModule).toMatch(/httpOnly: true/);
    expect(serverModule).toMatch(/sameSite: "lax"/);
    expect(serverModule).toMatch(/createHash\("sha256"\)/);
    expect(serverModule).toMatch(/randomBytes\(32\)/);
    expect(serverModule).toMatch(/getSupabaseAdmin\(\)/);
    expect(functionsModule).not.toMatch(/getSupabaseAdmin/);
    expect(functionsModule).toMatch(/recordGuestListingHype/);
    expect(functionsModule).toMatch(/resolveGuestVisitorKey/);
    expect(functionsModule).toMatch(/export const addGuestListingHype/);
  });
});
