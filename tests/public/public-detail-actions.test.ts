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

  it("removes Register from discovery cards and keeps View event/tournament as the CTA", () => {
    expect(discovery).not.toContain("/register/event/$slug");
    expect(discovery).not.toContain("/t/$slug/register");
    expect(discovery).not.toContain("td-card-register-button");
    expect(discovery).toContain("View event");
    expect(discovery).toContain("View tournament");
    expect(discovery).toContain("hypeSlot");
    expect(discovery).toContain("Most hyped");
  });

  it("shares one row between heading and search/filter on desktop and stacks on mobile", () => {
    expect(discoveryCss).toMatch(
      /@media \(min-width: 721px\)\s*\{[\s\S]*?\.td-discovery-topbar\s*\{[^}]*flex-direction:\s*row/s,
    );
    expect(discoveryCss).toMatch(
      /@media \(max-width: 720px\)\s*\{[\s\S]*?\.td-discovery-toolbar\s*\{[^}]*flex-direction:\s*column/s,
    );
  });

  it("shows Register on the event page only from authoritative availability", () => {
    expect(eventRoute).toContain('usePublicListingRegistration("event", slug)');
    expect(eventRoute).toContain('to="/register/event/$slug"');
    expect(eventRoute).toMatch(/registration\.data\?\.available\s*&&\s*registration\.data\.href/);
    expect(eventRoute).toContain('listingType="event"');
  });

  it("shows Register on standalone tournament pages only from authoritative availability", () => {
    expect(tournamentRoute).toContain('usePublicListingRegistration("tournament", slug)');
    expect(tournamentRoute).toContain('to="/t/$slug/register"');
    expect(tournamentRoute).toMatch(
      /!t\.event\s*&&\s*registration\.data\?\.available\s*&&\s*registration\.data\.href/,
    );
    expect(tournamentRoute).toContain('listingType="tournament"');
  });
});
