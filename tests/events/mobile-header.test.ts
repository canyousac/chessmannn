/**
 * Mobile header refinement: no Back button, Phase visible on the left, and
 * secondary actions inside the shared ⋮ overflow menu. Source-shape assertions
 * in line with the existing UI suites.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const eventDetail = read("src/routes/_authenticated/events.$id.tsx");
const eventShare = read("src/components/events/EventRegistrationLinkActions.tsx");
const shareControl = read("src/components/tournaments/SharePublicPageButton.tsx");
const tournamentHeader = read("src/components/tournaments/TournamentHeader.tsx");
const tournamentDetail =
  read("src/routes/_authenticated/tournaments.$slug.tsx") +
  read("src/components/workspace/TournamentDashboard.tsx");
const settings = read("src/routes/_authenticated/tournaments_.$slug.settings.tsx");
const linkActions = read("src/components/registration/PublicLinkActions.tsx");
const workspace = read("src/components/events/EventPlayerWorkspace.tsx");
const enrollMenu = read("src/components/tournaments/EnrollPlayersMenu.tsx");
const rowActions = read("src/components/common/RowActions.tsx");

describe("event detail mobile header", () => {
  it("has no Back button", () => {
    expect(eventDetail).not.toContain(">Back<");
    expect(eventDetail).not.toContain('<Link to="/events">Back</Link>');
  });

  it("shows a read-only public/offline pill and no lifecycle dropdown", () => {
    expect(eventDetail).toContain("<PublicVisibilityPill");
    expect(eventDetail).not.toContain("EventPhaseSelect");
  });

  it("changes visibility through the existing event update mutation", () => {
    expect(eventDetail).toContain("updateEventFn({ data: { id, patch: { status } } })");
    expect(eventDetail).toContain("<EventRegistrationLinkActions");
    expect(eventShare).toContain("<SharePublicPageButton");
  });

  it("keeps the header free of lifecycle actions and both share targets in one control", () => {
    // Archive/restore/delete moved to the end of the Event details section.
    expect(eventDetail).not.toContain('<RowActions label="More actions"');
    expect(eventDetail).not.toContain('<RowActions label="Event actions"');
    expect(eventDetail).not.toContain("publicEventPath(ev.slug)");
    expect(eventDetail).not.toContain("<Settings");
    expect(shareControl).toContain("SegmentedTabsList");
    expect(shareControl).toContain('value="page"');
    expect(shareControl).toContain('value="form"');
  });

  it("preserves the draft visibility rule for sharing", () => {
    expect(eventDetail).toContain('ev.status !== "draft"');
  });
});

describe("event registration link actions", () => {
  it("supports both a button row and menu items from one implementation", () => {
    expect(linkActions).toContain("asMenuItems");
    expect(linkActions).toContain("DropdownMenuItem");
    expect(linkActions).toContain("Copy registration link");
    expect(linkActions).toContain("Share");
    expect(linkActions).toContain("Open registration page");
  });
});

describe("tournament detail header", () => {
  it("has no Back button in the header or settings screen", () => {
    expect(tournamentHeader).not.toContain("Back");
    expect(settings).not.toContain("Back to {tournament.name}");
    expect(settings).not.toContain("ArrowLeft");
  });

  it("shows the public/offline pill in the breadcrumb trail instead of a phase selector", () => {
    expect(tournamentHeader).toContain("<PublicVisibilityPill");
    expect(tournamentHeader).not.toContain("TournamentPhaseSelect");
  });

  it("keeps secondary actions at md+ and no longer carries lifecycle or registration", () => {
    // Registration is a top-level workspace (/registrations), not a tournament
    // header entry point.
    expect(tournamentHeader).not.toContain("<RegistrationMenu");
    expect(tournamentHeader).not.toContain("Registration Module");
    expect(tournamentHeader).toContain("hidden flex-wrap items-center gap-2 md:flex");
  });

  it("keeps the header free of lifecycle actions, now at the end of Tournament details", () => {
    // Archive/restore/delete moved to the end of the Tournament details section.
    expect(tournamentHeader).not.toContain("<RowActions");
    expect(tournamentHeader).not.toContain("Archive tournament");
    expect(tournamentHeader).not.toContain("Delete tournament");
    expect(tournamentDetail).not.toContain('<RowActions label="Tournament actions"');
    expect(tournamentDetail).toContain("onArchive={() => setArchiveOpen(true)}");
    expect(read("src/components/tournaments/TournamentDetailsPanel.tsx")).toContain("td-danger");
  });
});

describe("tournament players actions", () => {
  it("renders Check-in and Add player side by side", () => {
    // The Players heading and its actions now come from the shared
    // CenterSection header (which renders the <h2> and right-aligns actions).
    expect(tournamentDetail).toContain("<CenterSection");
    expect(tournamentDetail).toContain('title="Players"');
    expect(tournamentDetail).toContain("Check-in");
    expect(tournamentDetail).toContain("<AddPlayerMenu");
    expect(tournamentDetail).not.toContain("EnrollPlayersMenu");
    const section = read("src/components/registration/center/CenterSection.tsx");
    expect(section).toContain('<h2 className="center-section-title">{title}</h2>');
    expect(section).toContain("flex flex-wrap items-center gap-2");
  });

  it("keeps per-player actions in the row overflow menu", () => {
    const panel = read("src/components/tournaments/TournamentPlayersPanel.tsx");
    expect(panel).toContain("RowActions");
  });
});

describe("event players workspace", () => {
  it("keeps Check-in in the header and moves player adding inside", () => {
    expect(workspace).toContain("Check-in");
    expect(workspace).toContain("<AddPlayerMenu");
    expect(workspace).not.toContain("<EnrollPlayersMenu");
    expect(workspace).not.toContain("Pick players once");
  });

  it("lets the enroll split button flex without overflowing", () => {
    expect(enrollMenu).toContain("className?: string");
    expect(enrollMenu).toContain('cn("flex min-w-0", className)');
  });
});
