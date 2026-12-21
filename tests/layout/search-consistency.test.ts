import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const searchSurfaces = [
  "src/components/checkin/CheckInFilters.tsx",
  "src/components/clubs/mobile/MobileClubsList.tsx",
  "src/components/clubs/mobile/MobileClubDetail.tsx",
  "src/components/events/EventParticipantsPanel.tsx",
  "src/components/registration/mobile/MobileRegistrationsList.tsx",
  "src/components/tournaments/mobile/MobileTournamentsList.tsx",
  "src/components/tournaments/AddFromClubDialog.tsx",
  "src/routes/_authenticated/registrations.$formId.entries.tsx",
  "src/routes/_authenticated/registrations.index.tsx",
  "src/components/workspace/TournamentsPage.tsx",
  "src/components/events/EventAllPlayersPanel.tsx",
];

describe("list search appearance", () => {
  it.each(searchSurfaces)("uses the shared search field in %s", (path) => {
    const source = readFileSync(resolve(process.cwd(), path), "utf8");
    expect(source).toContain("<FilterSearchInput");
    expect(source).not.toMatch(/<Input\s[^>]*placeholder="Search/);
  });

  it("keeps the shared field usable in narrow rows", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/components/common/filter-toolbar.tsx"),
      "utf8",
    );
    expect(source).toContain("relative min-w-0 flex-1");
    expect(source).toContain("h-11 w-full rounded-full");
    // The pill is 44px tall, so typed text carries its own size instead of the
    // 14px body default; dropping it makes what you type look lost inside it.
    expect(source).toMatch(/className="[^"]*h-11 w-full rounded-full[^"]*text-base/);
  });
});
