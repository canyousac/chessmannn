import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../db/migrations/20261221150000_event_homepage_listings.sql", import.meta.url),
  "utf8",
);
const api = readFileSync(
  new URL("../../src/services/academy/homepageListing.functions.ts", import.meta.url),
  "utf8",
);
const details = readFileSync(
  new URL("../../src/components/events/EventHomepageVisibilitySection.tsx", import.meta.url),
  "utf8",
);
const adminCard = readFileSync(
  new URL("../../src/components/admin/HomepageListingCard.tsx", import.meta.url),
  "utf8",
);
const discovery = readFileSync(
  new URL("../../src/components/public/TournamentDiscoveryPage.tsx", import.meta.url),
  "utf8",
);

describe("event homepage listings", () => {
  it("uses the existing event and organization relationships without fabricating tournaments", () => {
    expect(migration).toMatch(/event_id uuid not null references public\.events\(id\)/i);
    expect(migration).toMatch(
      /select e\.organization_id into _academy_id[\s\S]*?from public\.events e/i,
    );
    expect(migration).toMatch(/requested_by uuid not null references auth\.users\(id\)/i);
    expect(migration).toMatch(
      /create unique index event_homepage_one_active_submission_idx[\s\S]*?on public\.event_homepage_submissions\(event_id\)[\s\S]*?status in \('pending','changes_requested','approved'\)/i,
    );
    expect(migration).not.toMatch(/insert into public\.tournaments/i);
    expect(migration).toMatch(/create table public\.event_homepage_submission_history/i);
  });

  it("keeps event submissions authenticated, row-protected, and admin-published only", () => {
    expect(migration).toMatch(/if auth\.uid\(\) is null then raise exception 'not_authenticated'/i);
    expect(migration).toMatch(
      /alter table public\.event_homepage_submissions enable row level security/i,
    );
    expect(migration).toMatch(
      /perform public\.homepage_listing_assert_admin\(\)[\s\S]*?admin_publish_event_homepage_listing/i,
    );
    expect(migration).toMatch(/_submission\.status <> 'approved'/i);
    expect(migration).toMatch(/_event_status = 'draft'/i);
    expect(migration).toMatch(/can_manage_request boolean/i);
    expect(migration).toMatch(/s\.can_view_details/i);
    expect(migration).toMatch(/publication_state = 'unpublished'/i);
  });

  it("serves one event-level public result with its existing registration and event links", () => {
    expect(migration).toMatch(/create or replace function public\.public_homepage_discovery/i);
    expect(migration).toMatch(/'event'::text[\s\S]*?from public\.event_homepage_submissions/i);
    expect(migration).toMatch(
      /exists\(select 1 from public\.registration_forms rf where rf\.event_id = e\.id and rf\.status::text = 'published'\)/i,
    );
    expect(migration).toMatch(
      /s\.status = 'approved'[\s\S]*?s\.publication_state in \('published','scheduled'\)/i,
    );
    expect(migration).toMatch(
      /not exists \([\s\S]*?from public\.event_homepage_submissions es[\s\S]*?where es\.event_id = t\.event_id/i,
    );
    expect(api).toMatch(/academy_request_event_homepage_listing/);
    expect(api).toMatch(/admin_homepage_listings_combined/);
    expect(details).toMatch(/Request homepage listing/);
    expect(adminCard).toMatch(/Existing public event page/);
    expect(adminCard).toMatch(/Existing event registration/);
    expect(discovery).toMatch(/to="\/event\/\$slug"/);
    expect(discovery).toMatch(/to="\/register\/event\/\$slug"/);
    expect(discovery).toMatch(/tournament\.target_type === "event"/);
  });
});
