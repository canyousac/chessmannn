import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { homepageListingErrorMessage } from "@/services/academy/homepageListing-errors";

const migration = readFileSync(
  new URL("../../db/migrations/20261221150000_event_homepage_listings.sql", import.meta.url),
  "utf8",
);
const associationFix = readFileSync(
  new URL(
    "../../db/migrations/20261221160000_event_homepage_association_lookup.sql",
    import.meta.url,
  ),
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
const classicEventDetails = readFileSync(
  new URL("../../src/components/classic/EventDetailPage.tsx", import.meta.url),
  "utf8",
);
const eventDashboard = readFileSync(
  new URL("../../src/routes/_authenticated/events.$id.tsx", import.meta.url),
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
  it("reports a missing event separately from broken organization data", () => {
    expect(homepageListingErrorMessage(new Error("event_not_found"))).toMatch(
      /event no longer exists/i,
    );
    expect(homepageListingErrorMessage(new Error("event_missing_organization"))).toMatch(
      /no valid organization association/i,
    );
  });

  it("resolves event ownership from events.organization_id without requiring academy kind", () => {
    expect(associationFix).toMatch(/from public\.events e\s+where e\.id = _event_id/i);
    expect(associationFix).toMatch(/raise exception 'event_not_found'/i);
    expect(associationFix).toMatch(/raise exception 'event_missing_organization'/i);
    const eventRpcFunctions = associationFix.split(
      "create or replace function public.public_homepage_discovery",
    )[0];
    expect(eventRpcFunctions).not.toMatch(/o\.kind::text\s*=\s*'academy'/i);
    const eventDiscoveryBranch =
      associationFix.match(
        /select s\.id, 'event'::text[\s\S]*?and \(_search is null or e\.name/i,
      )?.[0] ?? "";
    expect(eventDiscoveryBranch).toContain("e.organization_id = s.academy_id");
    expect(eventDiscoveryBranch).not.toMatch(/o\.kind/i);
    expect(associationFix).toMatch(/t\.is_public and o\.kind::text = 'academy'/i);
  });

  it("passes the same route event UUID from the details page to the request RPC", () => {
    expect(classicEventDetails).toMatch(/EventHomepageVisibilitySection eventId=\{id\}/);
    expect(details).toMatch(/request\(\{ data: \{ eventId \} \}\)/);
    expect(api).toMatch(/_event_id: data\.eventId/);
  });

  it("renders homepage visibility only inside the Event details tab", () => {
    for (const source of [eventDashboard, classicEventDetails]) {
      expect(source.match(/<EventHomepageVisibilitySection/g)).toHaveLength(1);
      const sectionIndex = source.indexOf("<EventHomepageVisibilitySection");
      const detailsTabIndex = source.indexOf('<TabsContent value="details"');
      expect(detailsTabIndex).toBeGreaterThan(-1);
      expect(sectionIndex).toBeGreaterThan(detailsTabIndex);
    }
  });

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

  it("serves one event-level public result with its existing event links and detail-page registration", () => {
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
    expect(discovery).toMatch(/registration_available === true/);
    expect(discovery).toMatch(/listingKind\(tournament\) === "event"/);
  });
});
