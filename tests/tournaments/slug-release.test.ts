/**
 * Permanent-delete slug behaviour for tournaments (mirror of
 * tests/events/event-name-uniqueness.test.ts for events).
 *
 * Contract:
 *  - permanently deleting a tournament releases its slug for reuse;
 *  - an archived tournament keeps reserving its slug;
 *  - an active tournament keeps reserving its slug;
 *  - the unique index stays in place — reuse comes from the row being gone,
 *    not from a relaxed constraint.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { slugify } from "@/services/tournament/tournaments.schema";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

/** In-memory tournaments table with the real globally unique slug index. */
class TournamentsTable {
  rows: { id: string; org: string; name: string; slug: string; status: string }[] = [];
  private seq = 0;

  /** Mirrors pickAvailableSlug: probes for a free slug, status-agnostic. */
  private pickSlug(base: string) {
    const stem = base || "tournament";
    for (let i = 0; i < 50; i++) {
      const candidate = i === 0 ? stem : `${stem}-${i + 1}`;
      if (!this.rows.some((r) => r.slug === candidate)) return candidate;
    }
    return `${stem}-x`;
  }

  create(org: string, name: string, status = "draft") {
    const slug = this.pickSlug(slugify(name));
    const row = { id: `t${++this.seq}`, org, name, slug, status };
    this.rows.push(row);
    return row;
  }

  /** Mirrors deleteTournamentsCascade: hard delete, no soft-deleted state. */
  delete(id: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => r.id !== id);
    return this.rows.length < before;
  }
}

describe("tournament slug released by permanent deletion", () => {
  it("reuses the slug after a permanent delete", () => {
    const t = new TournamentsTable();
    const first = t.create("org-1", "Men champion ship");
    expect(first.slug).toBe("men-champion-ship");

    expect(t.delete(first.id)).toBe(true);
    expect(t.rows).toHaveLength(0);

    const again = t.create("org-1", "Men champion ship");
    expect(again.slug).toBe("men-champion-ship");
    expect(again.id).not.toBe(first.id);
  });

  it("keeps the slug reserved while an active tournament holds it", () => {
    const t = new TournamentsTable();
    t.create("org-1", "Men champion ship", "running");
    const second = t.create("org-1", "Men champion ship");
    expect(second.slug).toBe("men-champion-ship-2");
    expect(t.rows).toHaveLength(2);
  });

  it("keeps the slug reserved while an archived tournament holds it", () => {
    const t = new TournamentsTable();
    t.create("org-1", "Men champion ship", "archived");
    const second = t.create("org-1", "Men champion ship");
    expect(second.slug).toBe("men-champion-ship-2");
  });

  it("reserves the slug across organizations, since the slug is the public URL", () => {
    const t = new TournamentsTable();
    t.create("org-1", "Men champion ship");
    expect(t.create("org-2", "Men champion ship").slug).toBe("men-champion-ship-2");
  });
});

describe("tournament delete implementation contract", () => {
  const cascade = read("src/services/deletion/cascade.ts");
  const functions = read("src/services/tournament/tournaments.functions.ts");
  const migration = read("db/migrations/20260729000500_tournaments.sql");

  it("hard-deletes the tournament row rather than flagging it", () => {
    expect(cascade).toMatch(/deleteIn\(supabase as unknown as AnyClient, "tournaments", "id"/);
    expect(cascade).not.toMatch(/deleted_at|is_deleted/);
    expect(functions).not.toMatch(/deleted_at/);
  });

  it("keeps the slug unique in the database", () => {
    expect(migration).toMatch(/slug text not null unique|unique.*slug/i);
  });

  it("keeps authorization and confirmation on the delete path", () => {
    expect(functions).toMatch(/assertPermanentDeleteConfirmed\(data\.confirmation\)/);
    expect(functions).toMatch(
      /authorizeTournamentOperation\(context, data\.id, "overview\.update"\)/,
    );
    expect(functions).toMatch(/assertAcademyAdmin\(context\)/);
  });

  it("never deletes shared players as part of a tournament delete", () => {
    expect(cascade).not.toMatch(/from\("players"\)/);
  });
});
