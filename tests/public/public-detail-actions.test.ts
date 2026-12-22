import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const discovery = readFileSync(
  resolve(process.cwd(), "src/components/public/TournamentDiscoveryPage.tsx"),
  "utf8",
);
const discoveryCss = readFileSync(
  resolve(process.cwd(), "src/styles/tournament-discovery.css"),
  "utf8",
);
const eventRoute = readFileSync(resolve(process.cwd(), "src/routes/event.$slug.tsx"), "utf8");
const tournamentRoute = readFileSync(
  resolve(process.cwd(), "src/routes/t.$slug.index.tsx"),
  "utf8",
);

describe("public discovery and detail actions", () => {
  it("places Login before the appearance/hamburger menu in the discovery header", () => {
    const authIndex = discovery.indexOf("<PublicAuthAction />");
    const menuIndex = discovery.indexOf("<PublicAppearanceMenuButton ");
    expect(authIndex).toBeGreaterThan(-1);
    expect(menuIndex).toBeGreaterThan(authIndex);
  });

  it("uses one conditional Register/View action and a matching whole-card hit area", () => {
    expect(discovery).toContain('to="/register/event/$slug"');
    expect(discovery).toContain('to="/t/$slug/register"');
    expect(discovery).toContain('to="/event/$slug"');
    expect(discovery).toContain('to="/t/$slug"');
    expect(discovery).toContain("td-card-register-button");
    expect(discovery).toContain("td-card-hitarea");
    expect(discovery).toContain("View event");
    expect(discovery).toContain("View tournament");
    expect(discovery).toContain("item.registration_available === true");
    expect(discovery).toContain("hypeSlot");
    expect(discovery).toContain("Most hyped");
    expect(discoveryCss).toMatch(/\.td-card-hitarea\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/s);
  });

  it("shares one row between heading and search/filter on desktop and stacks on mobile", () => {
    expect(discoveryCss).toMatch(
      /@media \(min-width: 721px\)\s*\{[\s\S]*?\.td-discovery-topbar\s*\{[^}]*flex-direction:\s*row/s,
    );
    expect(discoveryCss).toMatch(
      /@media \(max-width: 720px\)\s*\{[\s\S]*?\.td-discovery-toolbar\s*\{[^}]*flex-direction:\s*column/s,
    );
  });

  it("shows Register or View event on the event page from authoritative availability", () => {
    expect(eventRoute).toContain('usePublicListingRegistration("event", slug)');
    expect(eventRoute).toContain('to="/register/event/$slug"');
    expect(eventRoute).toMatch(/registration\.data\?\.available\s*&&\s*registration\.data\.href/);
    expect(eventRoute).toContain("View event");
    expect(eventRoute).toContain('to="/event/$slug"');
    expect(eventRoute).toContain('listingType="event"');
  });

  it("shows Register or View tournament on standalone tournament pages from authoritative availability", () => {
    expect(tournamentRoute).toContain('usePublicListingRegistration("tournament", slug)');
    expect(tournamentRoute).toContain('to="/t/$slug/register"');
    expect(tournamentRoute).toMatch(/!t\.event \?/);
    expect(tournamentRoute).toMatch(
      /registration\.data\?\.available\s*&&\s*registration\.data\.href/,
    );
    expect(tournamentRoute).toContain("View tournament");
    expect(tournamentRoute).toContain('to="/t/$slug"');
    expect(tournamentRoute).toContain('listingType="tournament"');
  });
});
