/**
 * Event → Register Players workspace: section selection is the only new logic.
 * Player editing, check-in, removal, archive and deletion are delegated to the
 * canonical tournament implementations, which their own suites cover.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveSelectedSection, sectionPlayersLabel } from "@/lib/events/section-selection";

const sections = [
  { id: "t-blitz", name: "Blitz Open", player_count: 3 },
  { id: "t-test1", name: "test1", player_count: 0 },
];

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("event section selection", () => {
  it("defaults to the first section", () => {
    expect(resolveSelectedSection(sections, null)?.id).toBe("t-blitz");
  });

  it("selects the requested section", () => {
    expect(resolveSelectedSection(sections, "t-test1")?.id).toBe("t-test1");
  });

  it("rejects a tournament that does not belong to the event", () => {
    expect(resolveSelectedSection(sections, "tournament-from-other-org")?.id).toBe("t-blitz");
  });

  it("returns null for an event without sections", () => {
    expect(resolveSelectedSection([], "t-blitz")).toBeNull();
  });

  it("labels the managed section with an authoritative count", () => {
    expect(sectionPlayersLabel("Blitz Open", 3)).toBe("Blitz Open · 3 players");
    expect(sectionPlayersLabel("test1", 0)).toBe("test1 · 0 players");
    expect(sectionPlayersLabel("Rapid", 1)).toBe("Rapid · 1 player");
  });
});

describe("workspace reuses the tournament player implementation", () => {
  const source = read("src/components/events/EventPlayerWorkspace.tsx");

  it("renders the canonical players panel and check-in panel", () => {
    expect(source).toContain("TournamentPlayersPanel");
    expect(source).toContain("CheckInPanel");
  });

  it("uses the existing per-tournament server functions only", () => {
    expect(source).toContain("listEnrollments");
    expect(source).toContain("unenrollPlayer");
    expect(source).toContain("getRoundEligibility");
  });

  it("keys check-in and roster state per tournament, never per event", () => {
    expect(source).toContain('["tournament-enrollments", tournamentId]');
    expect(source).toContain('["round-eligibility", tournamentId]');
    expect(source).not.toContain("event_player");
  });

  it("shows an explicit empty state instead of a blank table", () => {
    expect(source).toContain("No players registered in this tournament yet.");
  });
});

describe("event with zero tournaments lists event registrations", () => {
  const source = read("src/components/events/EventPlayerWorkspace.tsx");
  const panel = read("src/components/events/EventParticipantsPanel.tsx");
  const service = read("src/services/registration/eventParticipants.functions.ts");

  it("renders the event participants panel instead of the section gate", () => {
    expect(source).toContain("EventParticipantsPanel");
    expect(source).not.toContain("Add a section to this event before managing players.");
  });

  it("reads only event-level parent registrations for the caller's organization", () => {
    expect(service).toContain('.eq("event_id", data.event_id)');
    expect(service).toContain('.is("tournament_id", null)');
    expect(service).toContain('.is("parent_registration_id", null)');
    expect(service).toContain('.eq("organization_id", org.id)');
    expect(service).toContain("requireSupabaseAuth");
  });

  it("shows the real participant fields and never creates a tournament", () => {
    expect(panel).toContain("full_name");
    expect(panel).toContain("payment_status");
    expect(panel).toContain("submitted_at");
    expect(panel).not.toContain("insert");
    expect(panel).not.toContain("createTournament");
  });
});

describe("event page Players tab is the only player workspace", () => {
  const source = read("src/routes/_authenticated/events.$id.tsx");

  it("labels the tab Players and drops the old label", () => {
    expect(source).toContain('["registration", "Players"]');
    expect(source).not.toContain("Register Players");
  });

  it("removes the bulk registration UI entirely", () => {
    expect(source).not.toContain("Bulk registration");
    expect(source).not.toContain("Pick players once");
    expect(source).not.toContain("PlayerPicker");
    expect(source).not.toContain("registerPlayersToSections");
    expect(source).not.toContain("Select all visible");
  });

  it("mounts the shared player workspace and keeps registration links", () => {
    expect(source).toContain("EventPlayerWorkspace");
    expect(source).toContain("EventRegistrationLinkActions");
  });
});

describe("workspace keeps the tournament enrollment workflow", () => {
  const source = read("src/components/events/EventPlayerWorkspace.tsx");

  it("reuses the tournament enrollment components and mutation", () => {
    expect(source).toContain("AddPlayerMenu");
    expect(source).toContain("EnrollmentDialog");
    expect(source).toContain("enrollPlayers");
  });

  it("does not reintroduce bulk section registration", () => {
    expect(source).not.toContain("registerPlayersToSections");
    expect(source).not.toContain("Pick players once");
  });
});

describe("events list row opens the event", () => {
  // Row rendering and navigation live in the shared EventTable component,
  // now used from the Tournaments page (the legacy /events list is a redirect).
  const tableSource = read("src/components/events/EventTable.tsx");

  it("navigates on row click and on keyboard activation", () => {
    expect(tableSource).toContain('navigate({ to: "/events/$id", params: { id } })');
    expect(tableSource).toContain("tabIndex={0}");
    expect(tableSource).toContain('e.key === "Enter"');
  });

  it("stops action clicks from triggering row navigation", () => {
    expect(tableSource).toContain("e.stopPropagation()");
  });
});
