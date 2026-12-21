/**
 * Tournament Settings — compact settings-console layout.
 *
 * UI restructuring only: the same `TournamentFormFields` implementation now
 * renders either the historical dialog body (`layout="flat"`) or the card grid
 * used by the settings page (`layout="cards"`). These source-shape assertions
 * (in line with the other UI suites) guard that no control, value binding or
 * mutation was lost in the restructuring.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const fields = read("src/components/tournaments/TournamentFormFields.tsx");
const createFields = read("src/components/tournaments/TournamentCreateFields.tsx");
const page = read("src/components/tournaments/TournamentDetailsPanel.tsx");
const legacy = read("src/routes/_authenticated/tournaments_.$slug.settings.tsx");
const dashboard =
  read("src/routes/_authenticated/tournaments.$slug.tsx") +
  read("src/components/workspace/TournamentDashboard.tsx");
const dialog = read("src/components/tournaments/TournamentForm.tsx");
const share = read("src/components/tournaments/SharePublicPageButton.tsx");
const header = read("src/components/tournaments/TournamentHeader.tsx");

describe("tournament settings card layout", () => {
  it("renders the settings groups as cards", () => {
    for (const title of [
      "General Info",
      "Tournament Structure",
      "Venue Details",
      ">Registration</h2>",
    ]) {
      expect(fields).toContain(title);
    }
  });

  it("uses a two-column card grid on desktop and one column on mobile", () => {
    expect(fields).toContain('className="td-bento"');
    expect(read("src/styles/tournament-details.css")).toContain("repeat(12, minmax(0, 1fr))");
  });

  it("keeps Registration Management full width", () => {
    expect(fields).toContain('className="td-card td-registration"');
  });

  it("no longer exposes slug, registration code or player display controls", () => {
    for (const id of ["tslug", "tregcode"]) expect(fields).not.toContain(`id="${id}"`);
    expect(fields).not.toContain("Player display");
    expect(fields).not.toContain("PlayerDisplaySettings");
  });

  it("is opted into by the settings page only; the create dialog stays flat", () => {
    expect(page).toContain('layout="cards"');
    expect(dialog).not.toContain('layout="cards"');
  });
});

describe("general info card", () => {
  it("renders name and create-as", () => {
    expect(fields).toContain('id="tname"');
    expect(fields).toContain("<Label>Create as</Label>");
    expect(fields).toContain("Standalone tournament");
    expect(fields).toContain("Event section");
  });

  it("keeps the slug on the record so public links stay valid", () => {
    expect(fields).not.toContain('id="tslug"');
    expect(read("src/lib/registration/public-link.ts")).toContain("return `/t/${slug}`;");
  });
});

describe("tournament structure card", () => {
  it("renders rounds, pairing system and the tiebreak editor", () => {
    expect(fields).toContain('id="trounds"');
    expect(fields).toContain("<Label>Pairing system</Label>");
    expect(fields).toContain("<TiebreakOrderEditor");
    for (const v of ["dutch_swiss", "round_robin", "manual"]) expect(fields).toContain(v);
  });
});

describe("venue details card", () => {
  it("renders every venue field and keeps event inheritance wording", () => {
    for (const id of ["tvenue", "tvenueaddress", "tvenuemaps"]) {
      expect(fields).toContain(`id="${id}"`);
    }
    expect(fields).toContain("Leave empty to inherit from the event.");
  });
});

describe("share public page", () => {
  it("no longer lives in settings", () => {
    expect(fields).not.toContain("Public tournament");
    expect(fields).not.toContain("Visibility &amp; Links");
  });

  it("is an action on the tournament page", () => {
    expect(header).toContain("<SharePublicPageButton");
    expect(share).toContain("Share public page");
    expect(share).toContain("Make it available to anyone with the public link.");
    expect(share).toContain("Enable public page");
    expect(share).toContain("onCopy={() => void copy()}");
    expect(share).toContain("Open public page");
    expect(share).toContain("Take public page offline");
    expect(share).toContain("`${origin}${publicPath}`");
    expect(header).toContain("publicTournamentPath(tournament.slug)");
  });
});

describe("registration management card", () => {
  it("reuses the existing registration link and form-builder actions", () => {
    expect(fields).toContain("href={shareableRegistrationPath({");
    expect(fields).toContain('to="/registrations/$formId/form"');
    expect(fields).toContain("Create registration form");
    expect(fields).toContain('aria-label="Registration enabled"');
  });
});

describe("save / cancel", () => {
  it("keeps the existing mutation and cancel navigation", () => {
    expect(page).toContain("updateMut.mutate(values)");
    expect(page).toContain("onCancel()");
    expect(page).not.toContain("autosave");
  });

  it("redirects legacy settings links into Tournament details", () => {
    expect(legacy).toContain('to: "/tournaments/$slug"');
    expect(legacy).toContain('search: { tab: "details" }');
    expect(legacy).toContain("replace: true");
  });

  it("places organizer-only details after Results without a header settings shortcut", () => {
    expect(dashboard).toContain('["players", "rounds", "standings", "details", "feedback"]');
    expect(dashboard).toContain('details: "Tournament details"');
    expect(dashboard).toContain('tab === "details" && canManage');
    expect(dashboard).toContain("<TournamentDetailsPanel");
    expect(header).not.toContain("Tournament settings");
    expect(header).not.toContain('to="/tournaments/$slug/settings"');
  });
});

describe("create tournament dialog", () => {
  it("opts the dialog into create mode", () => {
    expect(dialog).toContain('mode="create"');
  });

  it("shows only the five required creation fields", () => {
    expect(fields).toContain("<TournamentCreateFields");
    expect(createFields).toContain('id="tournament-name"');
    expect(createFields).toContain('id="tournament-dates"');
    expect(createFields).toContain('id="tournament-rounds"');
    expect(createFields).toContain('id="tournament-pairing-system"');
  });

  it("keeps advanced fields out of the create path", () => {
    const createStart = fields.indexOf('if (mode === "create")');
    const createEnd = fields.indexOf('if (layout === "cards")', createStart);
    const createBlock = fields.slice(createStart, createEnd);
    for (const id of ["tslug", "tregcode", "tvenue"]) {
      expect(createBlock).not.toContain(`id="${id}"`);
    }
    expect(createBlock).not.toContain("Player display");
    expect(createBlock).not.toContain("Registration Management");
    expect(createBlock).not.toContain("Public tournament");
    expect(createBlock).not.toContain("tiebreak");
    expect(createBlock).not.toContain("venue_address");
  });

  it("validates required dates and their ordering before submit", () => {
    expect(dialog).toContain("Start and end dates are required");
    expect(dialog).toContain("End date must be on or after the start date");
  });
});
