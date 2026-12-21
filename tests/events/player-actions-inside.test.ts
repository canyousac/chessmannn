/**
 * Event → Players: adding players lives inside the section, exactly like the
 * tournament Players tab — the page header keeps only Check-in. Source-shape
 * assertions in line with the existing UI suites.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const workspace = read("src/components/events/EventPlayerWorkspace.tsx");
const addMenu = read("src/components/tournaments/AddPlayerMenu.tsx");

/** Everything above the section pills is the page header. */
function header() {
  const pills = workspace.indexOf('aria-label="Event sections"');
  expect(pills).toBeGreaterThan(-1);
  return workspace.slice(0, pills);
}

describe("player actions sit inside the section", () => {
  it("puts the add-player control after the section pills, not in the header", () => {
    const pills = workspace.indexOf('aria-label="Event sections"');
    const actions = workspace.indexOf("{addPlayerMenu}");
    expect(actions).toBeGreaterThan(pills);
  });

  it("keeps the header free of enroll/add controls", () => {
    const top = header();
    expect(top).not.toContain("{addPlayerMenu}");
    expect(top).not.toContain("<EnrollPlayersMenu");
    expect(top).toContain("Check-in");
  });

  it("names the first control Add player, like the tournament tab", () => {
    expect(addMenu).toContain("Add player");
    expect(workspace).toContain("<AddPlayerMenu");
    expect(workspace).toContain("onAddPlayer=");
    expect(workspace).toContain("onAddFromClub=");
    expect(workspace).toContain("onImportPlayers=");
  });

  it("points the empty state at the control that is now inside", () => {
    expect(workspace).toContain("Use “Add player” above");
    expect(workspace).not.toContain("Use “Enroll Players” above");
  });

  it("adds into the selected pill: every tournament from All players, no Add to picker", () => {
    expect(workspace).not.toContain('aria-label="Add players to tournament"');
    expect(workspace).toContain("showAll ? sections.map((s) => s.id)");
  });

  it("anchors Add player at the right end of the action row", () => {
    const actions = workspace.indexOf("{addPlayerMenu}");
    const rightAligned = workspace.search(/className="ml-auto\b/);
    expect(rightAligned).toBeGreaterThan(-1);
    expect(rightAligned).toBeLessThan(actions);
  });
});

describe("adding players reuses the tournament flows", () => {
  it("creates one player through the tournament server function", () => {
    expect(workspace).toContain("createPlayerForTournament");
    expect(workspace).toContain("<PlayerFormDialog");
  });

  it("imports a roster through the tournament import dialog", () => {
    expect(workspace).toContain("<ImportPlayersDialog");
    expect(workspace).toContain("bulkCreatePlayers");
  });

  it("never invents an event-level enrollment path", () => {
    expect(workspace).toContain("enrollPlayers");
    expect(workspace).not.toContain("registerPlayersToSections");
    expect(workspace).not.toContain("Pick players once");
  });
});
