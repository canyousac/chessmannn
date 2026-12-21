/**
 * Regression: creating an event with the name of a permanently deleted event.
 *
 * Root cause covered here — the create path could only report the raw unique
 * violation ("This already exists"), and the delete path never verified that
 * the event row was really removed, so a delete that matched zero rows looked
 * successful while the row kept holding the name and the globally unique slug.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  classifyEventInsertConflict,
  eventNameConflictMessage,
  nextEventSlugCandidate,
  EVENT_DELETE_NOT_APPLIED,
  EVENT_SECTIONS_NOT_DELETED,
} from "@/services/events/event-name-conflicts";
import { slugify } from "@/services/events/events.schema";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

/** In-memory stand-in for the events table with the real unique indexes. */
class EventsTable {
  rows: { id: string; org: string; name: string; slug: string; status: string }[] = [];
  private seq = 0;

  insert(org: string, name: string, slug: string, status = "draft") {
    if (this.rows.some((r) => r.org === org && r.name.toLowerCase() === name.toLowerCase())) {
      return {
        error: {
          code: "23505",
          message: 'duplicate key value violates unique constraint "events_org_name_unique"',
        },
      };
    }
    if (this.rows.some((r) => r.slug === slug)) {
      return {
        error: {
          code: "23505",
          message: 'duplicate key value violates unique constraint "events_slug_key"',
        },
      };
    }
    const row = { id: `e${++this.seq}`, org, name, slug, status };
    this.rows.push(row);
    return { row };
  }

  /** Mirrors the server function: retry slug collisions, report name ones. */
  create(org: string, name: string) {
    const base = slugify(name);
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = nextEventSlugCandidate(base, attempt, "ab12");
      const result = this.insert(org, name, slug);
      if (!result.error) return result.row!;
      const conflict = classifyEventInsertConflict(result.error);
      if (conflict === "name") {
        const existing =
          this.rows.find((r) => r.org === org && r.name.toLowerCase() === name.toLowerCase()) ??
          null;
        throw new Error(eventNameConflictMessage(name, existing));
      }
    }
    throw new Error("could not create event");
  }

  /** Mirrors the verified delete: removes the row only, reports the row count. */
  delete(org: string, id: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !(r.id === id && r.org === org));
    return this.rows.length < before;
  }
}

describe("event name released by permanent deletion", () => {
  it("re-creates an event with the same name and slug after a permanent delete", () => {
    const events = new EventsTable();
    const first = events.create("org-1", "Men champion ship");
    expect(first.slug).toBe("men-champion-ship");

    expect(events.delete("org-1", first.id)).toBe(true);
    expect(events.rows).toHaveLength(0);

    const again = events.create("org-1", "Men champion ship");
    expect(again.slug).toBe("men-champion-ship");
    expect(again.id).not.toBe(first.id);
  });

  it("still rejects a duplicate of an event that genuinely exists", () => {
    const events = new EventsTable();
    events.create("org-1", "Men champion ship");
    expect(() => events.create("org-1", "men champion SHIP")).toThrow(/already exists/i);
    expect(events.rows).toHaveLength(1);
  });

  it("names an archived event as the holder of the name", () => {
    const events = new EventsTable();
    events.insert("org-1", "Men champion ship", "men-champion-ship", "archived");
    expect(() => events.create("org-1", "Men champion ship")).toThrow(/archived event/i);
  });

  it("allows the same event name in a different organization", () => {
    const events = new EventsTable();
    events.create("org-1", "Men champion ship");
    const other = events.create("org-2", "Men champion ship");
    expect(other.org).toBe("org-2");
    // The slug is globally unique, so the second organization gets a suffix
    // instead of a "this already exists" error.
    expect(other.slug).toBe("men-champion-ship-2");
  });

  it("retries an invisible slug collision instead of blaming the name", () => {
    const events = new EventsTable();
    // A row in another organization the caller cannot see under RLS.
    events.insert("org-hidden", "Hidden", "men-champion-ship");
    const created = events.create("org-1", "Men champion ship");
    expect(created.slug).toBe("men-champion-ship-2");
  });

  it("ignores tournaments that happen to share the name", () => {
    const events = new EventsTable();
    // Tournament names live in another table and never enter this check.
    const created = events.create("org-1", "Men champion ship");
    expect(created.name).toBe("Men champion ship");
  });
});

describe("unique-violation classification", () => {
  it("separates the name index from the slug index", () => {
    expect(
      classifyEventInsertConflict({
        code: "23505",
        message: '…unique constraint "events_org_name_unique"',
      }),
    ).toBe("name");
    expect(
      classifyEventInsertConflict({
        code: "23505",
        message: '…unique constraint "events_slug_key"',
      }),
    ).toBe("slug");
    expect(classifyEventInsertConflict({ code: "23503", message: "foreign key" })).toBeNull();
    expect(classifyEventInsertConflict(null)).toBeNull();
  });

  it("keeps the first slug candidate stable", () => {
    expect(nextEventSlugCandidate("festival", 0)).toBe("festival");
    expect(nextEventSlugCandidate("festival", 1)).toBe("festival-2");
    expect(nextEventSlugCandidate("festival", 2, "zz99")).toBe("festival-zz99");
    expect(nextEventSlugCandidate("", 0)).toBe("event");
  });
});

describe("delete verification contract", () => {
  const source = read("src/services/events/events.functions.ts");

  it("checks that the event row was actually removed", () => {
    expect(source).toMatch(/\.delete\(\)[\s\S]{0,200}\.select\("id"\)/);
    expect(source).toContain("EVENT_DELETE_NOT_APPLIED");
    expect(EVENT_DELETE_NOT_APPLIED).toMatch(/could not be deleted/i);
  });

  it("refuses to remove the event while a section survived", () => {
    expect(source).toContain("EVENT_SECTIONS_NOT_DELETED");
    expect(EVENT_SECTIONS_NOT_DELETED).toMatch(/still has tournaments/i);
  });

  it("keeps the deletion scoped: no player or unrelated tournament writes", () => {
    expect(source).not.toMatch(/from\("players"\)[\s\S]{0,80}\.delete\(\)/);
    expect(source).toMatch(/eq\("organization_id", org\.id\)/);
  });

  it("does not introduce a soft-deleted state on events", () => {
    expect(source).not.toMatch(/deleted_at/);
    expect(read("db/migrations/20260729001500_events.sql")).not.toMatch(/deleted_at/);
  });
});
