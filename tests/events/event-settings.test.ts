import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const detail = read("src/routes/_authenticated/events.$id.tsx");
const settings = read("src/components/events/EventDetailsPanel.tsx");
const legacy = read("src/routes/_authenticated/events_.$id.settings.tsx");

describe("event settings page", () => {
  it("places Event details after Reports instead of a settings gear", () => {
    expect(detail).not.toContain("Edit details");
    expect(detail).not.toContain("EventDetailsDialog");
    expect(detail).not.toContain('aria-label="Event settings"');
    expect(detail).not.toContain('to="/events/$id/settings"');
    expect(detail).toContain('{ value: "details", label: "Event details" }');
    expect(detail.indexOf('{ value: "details", label: "Event details" }')).toBeLessThan(
      detail.indexOf('{ value: "reports", label: "Reports" }'),
    );
    expect(detail).toContain('<TabsContent value="details"');
    expect(detail).toContain("{canManage && (");
  });

  it("moves archive, restore and delete to the end of the event details section", () => {
    // The header keeps sharing only; the lifecycle actions live in the panel.
    expect(detail).not.toContain("Archive event");
    expect(detail).not.toContain("Restore event");
    expect(detail).not.toContain("Delete event");
    expect(settings).toContain("Archive event");
    expect(settings).toContain("Restore event");
    expect(settings).toContain("Delete event");
    // It is the last card of the bento, after the registration reference.
    expect(settings.indexOf("ed-k-danger")).toBeGreaterThan(settings.indexOf("ed-k6"));
    // The screen still owns the mutations and the confirmation dialogs.
    expect(settings).not.toContain("archiveEvent");
    expect(settings).not.toContain("deleteEvent");
    expect(detail).toContain("EventRegistrationLinkActions");
  });

  it("embeds the form without a separate page header and preserves legacy links", () => {
    expect(settings).not.toContain("Back to event");
    expect(settings).toContain("Event details");
    expect(legacy).toContain("throw redirect");
    expect(legacy).toContain('search: { tab: "details" }');
  });

  it("exposes the fields dropped from the minimal creation modal", () => {
    for (const id of [
      "ed-name",
      "ed-desc",
      "ed-venue",
      "ed-city",
      "ed-addr",
      "ed-maps",
      "ed-country",
      "ed-web",
      "ed-mail",
    ]) {
      expect(settings).toContain(`id="${id}"`);
    }
    expect(settings).toContain("CalendarGrid");
    expect(settings).not.toContain('id="ed-slug"');
    expect(settings).not.toContain("slugify");
    expect(settings).toContain("slug: event.slug");
  });

  it("saves through the existing updateEvent server action and stays on Event details", () => {
    expect(settings).toContain("updateEvent");
    expect(settings).toContain("useServerFn");
    expect(settings).not.toContain("supabase");
    expect(settings).toContain('search: { tab: "details" }');
    expect(settings).toContain("onCancel();");
  });

  it("does not reintroduce the legacy /events list as a destination", () => {
    expect(settings).not.toContain('to="/events"');
  });

  it("does not copy tournament-only settings into event settings", () => {
    for (const forbidden of ["rounds", "pairing", "tiebreak"]) {
      expect(settings.toLowerCase()).not.toContain(forbidden);
    }
  });
});

describe("publishing an event publishes its tournaments", () => {
  const fns = read("src/services/events/events.functions.ts");

  it("updateEvent cascades is_public to attached tournaments on publish", () => {
    const updateStart = fns.indexOf("export const updateEvent");
    const updateEnd = fns.indexOf("export const archiveEvent");
    const body = fns.slice(updateStart, updateEnd);
    expect(body).toContain('patch.status !== "draft"');
    expect(body).toContain('.from("tournaments")');
    expect(body).toContain("is_public: true");
    expect(body).toContain('.eq("is_public", false)');
  });

  it("attaching to an already-public event publishes the tournament", () => {
    const attachStart = fns.indexOf("export const attachTournament");
    const attachEnd = fns.indexOf("export const detachTournament");
    const body = fns.slice(attachStart, attachEnd);
    expect(body).toContain('status !== "draft"');
    expect(body).toContain("is_public: true");
  });
});
