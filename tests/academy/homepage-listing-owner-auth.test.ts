import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const requestMigration = readFileSync(
  new URL(
    "../../db/migrations/20261221130000_homepage_listing_any_authenticated_request.sql",
    import.meta.url,
  ),
  "utf8",
);
const baseMigration = readFileSync(
  new URL("../../db/migrations/20261221000000_tournament_homepage_listings.sql", import.meta.url),
  "utf8",
);
const requestFunction = requestMigration.slice(
  requestMigration.indexOf("create or replace function public.academy_request_homepage_listing"),
  requestMigration.indexOf("revoke all on function public.academy_request_homepage_listing"),
);

describe("homepage listing request authorization migration", () => {
  it("requires a signed-in user and derives the academy from the tournament", () => {
    expect(requestFunction).toMatch(/if auth\.uid\(\) is null/i);
    expect(requestFunction).toMatch(/select t\.organization_id[\s\S]*?from public\.tournaments t/i);
    expect(requestFunction).toMatch(/values \(_tournament_id, _academy_id, auth\.uid\(\)\)/i);
    expect(requestFunction).not.toMatch(/_academy_id\s+uuid\s*,\s*_tournament_id/i);
    expect(requestFunction).not.toMatch(/is_org_member|owner_id|organization_members/i);
  });

  it("keeps the RPC authenticated-only and rejects duplicate active submissions", () => {
    expect(requestMigration).toMatch(
      /on conflict \(tournament_id\) where status in \('pending','changes_requested','approved'\) do nothing/i,
    );
    expect(requestMigration).toMatch(/message = 'active_submission_exists'/i);
    expect(baseMigration).toMatch(/status text not null default 'pending'/i);
    expect(baseMigration).toMatch(/when 'pending' then s\.status = 'pending'/i);
    expect(requestMigration).toMatch(
      /revoke all on function public\.academy_request_homepage_listing\(uuid\) from public, anon/i,
    );
    expect(requestMigration).toMatch(
      /grant execute on function public\.academy_request_homepage_listing\(uuid\) to authenticated/i,
    );
  });

  it("preserves requester-only visibility and submission history without write grants", () => {
    expect(requestMigration).toMatch(/requested_by = auth\.uid\(\)/i);
    expect(requestMigration).toMatch(/tournament_homepage_history_read_requester/i);
    expect(requestMigration).not.toMatch(/grant\s+(?:insert|update|delete|all).*authenticated/i);
    expect(requestMigration).not.toMatch(/admin_notes\s+text|s\.admin_notes/i);
  });

  it("keeps pending submissions private and public discovery gated by approval and publication", () => {
    const publicQuery = baseMigration.slice(
      baseMigration.indexOf("create or replace function public.public_tournament_homepage"),
    );
    expect(publicQuery).toMatch(/s\.status = 'approved'/i);
    expect(publicQuery).toMatch(
      /s\.publication_state = 'published'[\s\S]*?s\.publication_state = 'scheduled'/i,
    );
    expect(publicQuery).toMatch(/s\.display_until is null or now\(\) < s\.display_until/i);
    expect(publicQuery).toMatch(/t\.is_public/i);
    expect(publicQuery).toMatch(/t\.status::text in \('registration','running'\)/i);
    expect(publicQuery).toMatch(/o\.kind::text = 'academy'/i);
    expect(publicQuery).toMatch(/m\.role::text in \('owner','admin'\)/i);
    expect(baseMigration).toMatch(/perform public\.homepage_listing_assert_admin\(\)/i);
  });
});
