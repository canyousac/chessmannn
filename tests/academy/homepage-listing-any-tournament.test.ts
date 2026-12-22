import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL(
    "../../db/migrations/20261221140000_homepage_listing_any_tournament.sql",
    import.meta.url,
  ),
  "utf8",
);
const baseMigration = readFileSync(
  new URL("../../db/migrations/20261221000000_tournament_homepage_listings.sql", import.meta.url),
  "utf8",
);
const requestFunction = migration.slice(
  migration.indexOf("create or replace function public.academy_request_homepage_listing"),
  migration.indexOf("revoke all on function public.academy_request_homepage_listing"),
);
const statusFunction = migration.slice(
  migration.indexOf("create or replace function public.academy_homepage_submission"),
  migration.indexOf("revoke all on function public.academy_homepage_submission"),
);
const publishFunction = migration.slice(
  migration.indexOf("create or replace function public.admin_publish_homepage_listing"),
  migration.indexOf("revoke all on function public.admin_publish_homepage_listing"),
);
const publicFunction = migration.slice(
  migration.indexOf("create or replace function public.public_tournament_homepage"),
  migration.indexOf("revoke all on function public.public_tournament_homepage"),
);

describe("homepage listing request access and publication rules", () => {
  it("allows any authenticated user to request an existing organization-linked tournament", () => {
    expect(requestFunction).toMatch(/security definer[\s\S]*?set search_path = ''/i);
    expect(requestFunction).toMatch(/if auth\.uid\(\) is null/i);
    expect(requestFunction).toMatch(
      /from public\.tournaments t[\s\S]*?join public\.organizations o/i,
    );
    expect(requestFunction).toMatch(/values \(_tournament_id, _academy_id, auth\.uid\(\)\)/i);
    expect(requestFunction).not.toMatch(
      /is_org_member|owner_id|organization_members|t\.status|is_public/i,
    );
    expect(requestFunction).toMatch(
      /on conflict \(tournament_id\) where status in \('pending','changes_requested','approved'\) do nothing/i,
    );
    expect(requestFunction).toMatch(
      /homepage_listing_append_history\(_submission_id, 'submitted'/i,
    );
    expect(requestFunction).toMatch(/return _submission_id/i);
  });

  it("shows active requests without exposing non-requester review details", () => {
    expect(statusFunction).toMatch(/auth\.uid\(\) is null/i);
    expect(statusFunction).toMatch(/s\.status in \('pending','changes_requested','approved'\)/i);
    expect(statusFunction).toMatch(
      /case when s\.can_view_details then s\.rejection_reason else null end/i,
    );
    expect(statusFunction).toMatch(/case when s\.can_view_details then coalesce/i);
    expect(statusFunction).not.toMatch(/o\.kind::text = 'academy'/i);
  });

  it("keeps publication actions admin-only and approval separate from publication", () => {
    expect(publishFunction).toMatch(/perform public\.homepage_listing_assert_admin\(\)/i);
    expect(publishFunction).toMatch(/_submission\.status <> 'approved'/i);
    expect(publishFunction).toMatch(/publication_state = 'unpublished'/i);
    expect(publishFunction).toMatch(
      /tournament must be public before its listing can be published/i,
    );
    expect(publishFunction).not.toMatch(/_tournament_status|status::text/i);
    expect(baseMigration).toMatch(/perform public\.homepage_listing_assert_admin\(\)/i);
  });

  it("publishes only approved, published or due scheduled listings within their display window", () => {
    expect(publicFunction).toMatch(/s\.status = 'approved'/i);
    expect(publicFunction).toMatch(
      /s\.publication_state = 'published'[\s\S]*?s\.publication_state = 'scheduled'/i,
    );
    expect(publicFunction).toMatch(/s\.display_until is null or now\(\) < s\.display_until/i);
    expect(publicFunction).toMatch(/t\.organization_id = s\.academy_id/i);
    expect(publicFunction).toMatch(/and t\.is_public/i);
    expect(publicFunction).not.toMatch(
      /t\.status::text in \('registration','running'\)|t\.start_date is not null|organization_members|o\.kind::text = 'academy'/i,
    );
    expect(migration).toMatch(
      /drop trigger if exists trg_tournament_homepage_expire_on_lifecycle/i,
    );
  });
});
