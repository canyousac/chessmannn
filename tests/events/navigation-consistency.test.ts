/**
 * Navigation & action-placement consistency: rows open, ⋮ holds secondary
 * actions, and lifecycle (phase) controls live only on detail pages.
 * These are source-shape assertions in line with the existing UI suites.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

// Row rendering and click/keyboard navigation live in the shared EventTable.
const eventTable = read("src/components/events/EventTable.tsx");
const eventDetail = read("src/routes/_authenticated/events.$id.tsx");
const eventShare = read("src/components/events/EventRegistrationLinkActions.tsx");
const tournamentTable = read("src/components/tournaments/TournamentTable.tsx");
const eventForm = read("src/components/events/EventFormDialog.tsx");

describe("events list", () => {
  it("opens the event from the row", () => {
    expect(eventTable).toContain('role="link"');
    expect(eventTable).toContain('navigate({ to: "/events/$id", params: { id } })');
    expect(eventTable).toContain('e.key === "Enter"');
  });

  it("does not navigate when the overflow cell is used", () => {
    expect(eventTable).toContain("onClick={(e) => e.stopPropagation()}");
  });
});

describe("event visibility control", () => {
  it("shows only a read-only public/offline pill in the detail header", () => {
    expect(eventDetail).toContain("<PublicVisibilityPill");
    expect(eventDetail).not.toContain("EventPhaseSelect");
  });

  it("uses the unified share control and reuses updateEvent", () => {
    expect(eventDetail).toContain("<EventRegistrationLinkActions");
    expect(eventShare).toContain("<SharePublicPageButton");
    expect(eventShare).toContain("registration={{");
    expect(eventDetail).toContain("updateEventFn({ data: { id, patch: { status } } })");
  });
});

describe("event creation form", () => {
  it("no longer duplicates the status control", () => {
    expect(eventForm).not.toContain("<Label>Status</Label>");
  });

  it("asks only for the name and the optional date range", () => {
    for (const id of ["ename", "event-dates"]) {
      expect(eventForm).toContain(`id="${id}"`);
    }
    for (const id of [
      "eslug",
      "edesc",
      "evenue",
      "ecity",
      "evenueaddress",
      "evenuemaps",
      "ecountry",
      "eweb",
      "email",
    ]) {
      expect(eventForm).not.toContain(`id="${id}"`);
    }
  });

  it("lets the server derive the slug instead of sending an empty placeholder", () => {
    expect(eventForm).toContain("slug.trim()");
  });
});

describe("event sections table", () => {
  it("opens the tournament from the row", () => {
    expect(eventDetail).toContain("aria-label={`Open tournament ${s.name}`}");
    expect(eventDetail).toContain(
      'navigate({ to: "/tournaments/$slug", params: { slug: s.slug } })',
    );
  });

  it("has no visible Open or Detach buttons", () => {
    expect(eventDetail).not.toContain("Open\n                            </Link>");
    expect(eventDetail).not.toMatch(/variant="ghost"[\s\S]{0,200}Detach\s*<\/Button>/);
  });

  it("keeps Detach in the overflow menu with confirmation and tournament safety", () => {
    expect(eventDetail).toContain("Detach");
    expect(eventDetail).toContain("RowActions");
    expect(eventDetail).toContain("The tournament itself is kept intact.");
    expect(eventDetail).toContain("detachMut.mutate(s.id)");
  });
});

describe("tournament list", () => {
  it("opens the tournament from the whole row", () => {
    expect(tournamentTable).toContain('role="link"');
    expect(tournamentTable).toContain("onClick={() => open(t.slug)}");
    expect(tournamentTable).toContain('e.key === "Enter"');
  });

  it("stops propagation on the actions cell", () => {
    expect(tournamentTable).toContain("onClick={(e) => e.stopPropagation()}");
  });

  it("keeps existing overflow actions and no Open button", () => {
    expect(tournamentTable).toContain("Edit");
    expect(tournamentTable).toContain("Delete");
    expect(tournamentTable).not.toContain(">Open<");
  });
});
