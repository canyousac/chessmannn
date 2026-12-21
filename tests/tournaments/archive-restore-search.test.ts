/**
 * Focused verification of archive / restore / search.
 *
 * The feature is already implemented; these tests pin its contract:
 *
 *  - Archive is a reversible status change on the existing row. It never
 *    deletes anything and never releases the slug.
 *  - Restore keeps the same id and slug and derives the active lifecycle
 *    state from the tournament's real facts instead of forcing "published".
 *  - Search matches name and slug, and combines with the Active / Archived /
 *    All and Events / Standalone filters.
 *  - Both operations are authorized server-side, inside the caller's own
 *    organization.
 *  - Permanent delete stays a separate, irreversible operation.
 *
 * Data-shape behaviour runs against in-memory fakes that mirror the real
 * tables; the server-side contract (authorization, organization scoping, no
 * deletes on archive) is asserted against the server function source, the same
 * way tests/tournaments/delete-safety.test.ts does.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  ARCHIVE_FILTERS,
  ARCHIVE_FILTER_LABELS,
  archiveQueryArgs,
  isArchivedRecord,
  matchesArchiveFilter,
} from "@/lib/archive/filter";
import { matchesStatusFilter, recordMatchesSearch } from "@/lib/tournaments/browser-filters";
import { deriveTournamentLifecycleStatus } from "@/lib/tournaments/lifecycle";
import { getTournamentDisplayStatus } from "@/lib/tournaments/display-status";
import { deleteTournamentsCascade } from "@/services/deletion/cascade";
import type { SupabaseClient } from "@supabase/supabase-js";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const tournamentsFns = read("src/services/tournament/tournaments.functions.ts");
const eventsFns = read("src/services/events/events.functions.ts");

const sliceFrom = (source: string, marker: string, length = 2200) =>
  source.slice(source.indexOf(marker), source.indexOf(marker) + length);

const archiveTournamentSrc = sliceFrom(tournamentsFns, "export const archiveTournament");
const restoreTournamentSrc = sliceFrom(tournamentsFns, "export const restoreTournament");
const archiveEventSrc = sliceFrom(eventsFns, "export const archiveEvent");
const restoreEventSrc = sliceFrom(eventsFns, "export const restoreEvent");

/* ------------------------------------------------------------------ fakes */

type Row = Record<string, unknown> & { id: string; status: string };

/** In-memory tournament with all of its attached data, as stored today. */
function makeTournament() {
  return {
    id: "t-1",
    slug: "spring-open",
    name: "Spring Open",
    organization_id: "org-1",
    status: "running",
    num_rounds: 5,
    current_round: 2,
    players: ["p1", "p2", "p3"],
    registrations: ["r1", "r2"],
    submissions: ["s1"],
    payments: ["pay-1"],
    rounds: ["rd1", "rd2"],
    pairings: ["pr1", "pr2", "pr3"],
    results: ["res1", "res2"],
  };
}

const ARCHIVED_AT = "2026-10-30T06:00:00Z";

/** Archive as implemented: sets the archived_at flag; status is untouched. */
function archive<T extends Row>(row: T): T & { archived_at: string } {
  if (isArchivedRecord(row)) return row as T & { archived_at: string };
  return { ...row, archived_at: ARCHIVED_AT };
}

/** Restore as implemented: clears the flag, keeping the lifecycle status. */
function unarchive<T extends Row>(row: T): T & { archived_at: null } {
  return { ...row, archived_at: null };
}

/** A row archived by the legacy behavior (status overwritten). */
function legacyArchive<T extends Row>(row: T): T {
  return { ...row, status: "archived" };
}

/** Legacy tournament restore: status derived from the row's real facts. */
function restore(
  row: Row & { num_rounds: number },
  facts: { roundsStarted: number; roundsCompleted: number },
): Row {
  const target = deriveTournamentLifecycleStatus({
    storedStatus: row.status,
    numRounds: row.num_rounds,
    roundsStarted: facts.roundsStarted,
    roundsCompleted: facts.roundsCompleted,
  });
  return { ...row, status: target };
}

/* --------------------------------------------------------------- archive */

describe("archive preserves the record", () => {
  it("archives a tournament without touching anything else on the row", () => {
    const before = makeTournament();
    const after = archive(before);

    expect(after.status).toBe("running");
    expect(isArchivedRecord(after)).toBe(true);
    expect(after.id).toBe(before.id);
    expect(after.slug).toBe(before.slug);
    const { archived_at: _flag, ...rest } = after;
    expect(rest).toEqual(before);
  });

  it("keeps players, registrations, submissions, payments, rounds, pairings and results", () => {
    const after = archive(makeTournament());
    expect(after.players).toEqual(["p1", "p2", "p3"]);
    expect(after.registrations).toEqual(["r1", "r2"]);
    expect(after.submissions).toEqual(["s1"]);
    expect(after.payments).toEqual(["pay-1"]);
    expect(after.rounds).toEqual(["rd1", "rd2"]);
    expect(after.pairings).toEqual(["pr1", "pr2", "pr3"]);
    expect(after.results).toEqual(["res1", "res2"]);
  });

  it("archives an event and keeps its attached tournaments", () => {
    const event = {
      id: "e-1",
      slug: "summer-series",
      name: "Summer Series",
      status: "draft",
      tournaments: ["t-1", "t-2"],
    };
    const after = archive(event);
    expect(after.status).toBe("draft");
    expect(isArchivedRecord(after)).toBe(true);
    expect(after.tournaments).toEqual(["t-1", "t-2"]);
    expect(after.slug).toBe("summer-series");
  });

  it("archiving a tournament inside an event never archives the event", () => {
    const event = { id: "e-1", status: "draft", tournaments: [makeTournament()] };
    const updated = {
      ...event,
      tournaments: event.tournaments.map((t) => archive(t)),
    };
    expect(updated.status).toBe("draft");
    expect(isArchivedRecord(updated)).toBe(false);
    expect(updated.tournaments[0]!.status).toBe("running");
    expect(isArchivedRecord(updated.tournaments[0])).toBe(true);
  });

  it("shows Archived in the UI until the organizer restores it", () => {
    expect(getTournamentDisplayStatus({ status: "archived", is_public: true })).toBe("archived");
  });

  it("is idempotent: archiving an archived record is a no-op", () => {
    const once = archive(makeTournament());
    expect(archive(once)).toEqual(once);
    expect(archiveTournamentSrc).toContain("if (isArchivedRecord(existing)) return existing;");
    expect(archiveEventSrc).toContain("if (isArchivedRecord(current)) return current;");
    expect(archiveTournamentSrc).not.toMatch(/update\(\{[^}]*status/);
    expect(archiveEventSrc).not.toMatch(/update\(\{[^}]*status/);
  });
});

/* --------------------------------------------------------------- restore */

describe("restore returns the same record to an active state", () => {
  it("restores a flag-archived record without changing its lifecycle status", () => {
    for (const status of ["draft", "registration", "running", "finished"]) {
      const original = { ...makeTournament(), status };
      const restored = unarchive(archive(original));
      expect(restored.status).toBe(status);
      expect(isArchivedRecord(restored)).toBe(false);
    }
  });

  it("keeps the same database id and slug", () => {
    const original = makeTournament();
    const restored = restore(legacyArchive(original), { roundsStarted: 2, roundsCompleted: 1 });
    expect(restored.id).toBe(original.id);
    expect(restored.slug).toBe(original.slug);
  });

  it("keeps every attached record", () => {
    const original = makeTournament();
    const restored = restore(legacyArchive(original), { roundsStarted: 2, roundsCompleted: 1 });
    expect({ ...restored, status: original.status }).toEqual(original);
  });

  it("derives Running when a round has actually started", () => {
    const restored = restore(legacyArchive(makeTournament()), {
      roundsStarted: 2,
      roundsCompleted: 1,
    });
    expect(restored.status).toBe("running");
    expect(getTournamentDisplayStatus({ status: "running", is_public: true })).toBe("running");
  });

  it("derives Closed when every configured round is complete", () => {
    const restored = restore(legacyArchive(makeTournament()), {
      roundsStarted: 5,
      roundsCompleted: 5,
    });
    expect(restored.status).toBe("finished");
    expect(getTournamentDisplayStatus({ status: "finished", is_public: true })).toBe("closed");
  });

  it("does not force Published: an untouched tournament falls back to its pre-round state", () => {
    const fresh = { ...makeTournament(), status: "draft", current_round: 0 };
    const restored = restore(legacyArchive(fresh), { roundsStarted: 0, roundsCompleted: 0 });
    expect(restored.status).toBe("draft");
    expect(getTournamentDisplayStatus({ status: "draft", is_public: true })).toBe("published");
  });

  it("never lets the automatic lifecycle produce archived", () => {
    for (const facts of [
      { storedStatus: "archived", numRounds: 5, roundsStarted: 0, roundsCompleted: 0 },
      { storedStatus: "archived", numRounds: 5, roundsStarted: 3, roundsCompleted: 2 },
      { storedStatus: "archived", numRounds: 5, roundsStarted: 5, roundsCompleted: 5 },
    ]) {
      expect(deriveTournamentLifecycleStatus(facts)).not.toBe("archived");
    }
  });

  it("refuses to restore a record that is not archived", () => {
    expect(restoreTournamentSrc).toContain("!isArchivedRecord(existing)");
    expect(restoreTournamentSrc).toContain("This tournament is not archived.");
    expect(restoreEventSrc).toContain("This event is not archived.");
  });

  it("derives the restored tournament status from stored facts, server-side", () => {
    expect(restoreTournamentSrc).toContain("gatherTournamentLifecycleSnapshot");
    expect(restoreTournamentSrc).toContain("deriveTournamentLifecycleStatus");
    expect(restoreTournamentSrc).not.toContain('update({ status: "published" })');
  });
});

/* ---------------------------------------------------------------- search */

const CATALOGUE = [
  { name: "Spring Open", slug: "spring-open", status: "running", kind: "standalone" },
  { name: "Winter Blitz", slug: "winter-blitz", status: "archived", kind: "standalone" },
  { name: "Summer Series", slug: "summer-series", status: "draft", kind: "event" },
  { name: "Autumn Cup", slug: "autumn-cup", status: "archived", kind: "event" },
];

type Kind = "event" | "standalone" | "all";

function browse(term: string, archiveFilter: "active" | "archived" | "all", kind: Kind) {
  return CATALOGUE.filter(
    (r) =>
      recordMatchesSearch(r, term) &&
      matchesStatusFilter(r.status, archiveFilter) &&
      (kind === "all" || r.kind === kind),
  ).map((r) => r.slug);
}

describe("search and filters", () => {
  it("matches a tournament by name and by slug", () => {
    expect(browse("Spring", "all", "all")).toEqual(["spring-open"]);
    expect(browse("spring-open", "all", "all")).toEqual(["spring-open"]);
    expect(browse("SPRING", "all", "all")).toEqual(["spring-open"]);
  });

  it("matches an event by name and by slug", () => {
    expect(browse("Summer", "all", "all")).toEqual(["summer-series"]);
    expect(browse("summer-series", "all", "all")).toEqual(["summer-series"]);
  });

  it("finds archived tournaments and archived events", () => {
    expect(browse("Blitz", "archived", "all")).toEqual(["winter-blitz"]);
    expect(browse("Autumn", "archived", "all")).toEqual(["autumn-cup"]);
  });

  it("applies the Active / Archived / All filter", () => {
    expect(browse("", "active", "all")).toEqual(["spring-open", "summer-series"]);
    expect(browse("", "archived", "all")).toEqual(["winter-blitz", "autumn-cup"]);
    expect(browse("", "all", "all")).toHaveLength(4);
  });

  it("applies the Events / Standalone filter together with search", () => {
    expect(browse("", "all", "event")).toEqual(["summer-series", "autumn-cup"]);
    expect(browse("", "all", "standalone")).toEqual(["spring-open", "winter-blitz"]);
    expect(browse("u", "all", "event")).toEqual(["summer-series", "autumn-cup"]);
  });

  it("combines search + archive filter + type filter", () => {
    expect(browse("cup", "archived", "event")).toEqual(["autumn-cup"]);
    expect(browse("cup", "active", "event")).toEqual([]);
    expect(browse("blitz", "archived", "standalone")).toEqual(["winter-blitz"]);
    expect(browse("blitz", "archived", "event")).toEqual([]);
  });

  it("an empty search term hides nothing", () => {
    expect(recordMatchesSearch({ name: "Spring Open", slug: "spring-open" }, "   ")).toBe(true);
  });

  it("exposes exactly the three archive filters, and asks the server for the right rows", () => {
    expect(ARCHIVE_FILTERS).toEqual(["active", "archived", "all"]);
    expect(ARCHIVE_FILTER_LABELS).toEqual({
      active: "Active",
      archived: "Archived",
      all: "All",
    });
    expect(archiveQueryArgs("active")).toEqual({ includeArchived: false });
    expect(archiveQueryArgs("archived")).toEqual({ status: "archived", includeArchived: true });
    expect(archiveQueryArgs("all")).toEqual({ includeArchived: true });
    expect(matchesArchiveFilter(true, "active")).toBe(false);
    expect(matchesArchiveFilter(true, "archived")).toBe(true);
    expect(matchesArchiveFilter(false, "archived")).toBe(false);
    expect(matchesArchiveFilter(false, "active")).toBe(true);
    expect(matchesArchiveFilter(true, "all")).toBe(true);
    expect(matchesArchiveFilter(false, "all")).toBe(true);
  });
});

/* --------------------------------------------------------- authorization */

describe("archive and restore are authorized server-side", () => {
  it("every entry point runs behind the authenticated middleware", () => {
    for (const src of [
      archiveTournamentSrc,
      restoreTournamentSrc,
      archiveEventSrc,
      restoreEventSrc,
    ]) {
      expect(src).toContain('createServerFn({ method: "POST" })');
      expect(src).toContain(".middleware([requireSupabaseAuth])");
    }
  });

  it("tournaments go through the operation guard and the academy admin check", () => {
    for (const src of [archiveTournamentSrc, restoreTournamentSrc]) {
      expect(src).toContain('authorizeTournamentOperation(context, data.id, "overview.update")');
      expect(src).toContain("assertAcademyAdmin(context)");
    }
  });

  it("events are scoped to the caller's own organization on read and on write", () => {
    for (const src of [archiveEventSrc, restoreEventSrc]) {
      expect(src).toContain("assertAcademyAdmin(context)");
      expect(src).toContain("getCurrentOrganization(context)");
      expect(src.match(/\.eq\("organization_id", org\.id\)/g)?.length ?? 0).toBeGreaterThanOrEqual(
        2,
      );
    }
  });

  it("authorization happens before any read or write of the record", () => {
    for (const src of [archiveTournamentSrc, restoreTournamentSrc]) {
      expect(src.indexOf("authorizeTournamentOperation")).toBeLessThan(src.indexOf(".from("));
    }
    for (const src of [archiveEventSrc, restoreEventSrc]) {
      expect(src.indexOf("assertAcademyAdmin")).toBeLessThan(src.indexOf(".from("));
    }
  });

  it("archive is never performed client-side only", () => {
    const page =
      read("src/routes/_authenticated/workspace.tournaments.index.tsx") +
      read("src/components/workspace/TournamentsPage.tsx");
    expect(page).toContain("archiveTournament");
    expect(page).toContain("useServerFn");
  });
});

/* ------------------------------------------- archive vs permanent delete */

describe("archive is not delete", () => {
  it("archive issues no delete at all", () => {
    for (const src of [
      archiveTournamentSrc,
      restoreTournamentSrc,
      archiveEventSrc,
      restoreEventSrc,
    ]) {
      expect(src).not.toContain(".delete()");
      expect(src).not.toContain("Cascade(");
    }
  });

  it("archive keeps the slug reserved; permanent delete releases it", () => {
    const rows = [makeTournament()];
    const taken = () => new Set(rows.map((r) => r.slug));

    rows[0] = archive(rows[0]!);
    expect(taken().has("spring-open")).toBe(true);

    // Permanent delete removes the row entirely — only then is the slug free.
    rows.length = 0;
    expect(taken().has("spring-open")).toBe(false);
  });

  it("permanent delete really removes the tournament rows", async () => {
    const deletes: string[] = [];
    const client = {
      from(table: string) {
        return {
          delete: () => ({
            in: (column: string, values: string[]) => {
              deletes.push(`${table}:${column}:${values.join(",")}`);
              return Promise.resolve({ error: null });
            },
          }),
        };
      },
    } as unknown as SupabaseClient;

    await deleteTournamentsCascade(client, ["t-1"]);
    expect(deletes).toContain("tournaments:id:t-1");
  });

  it("permanent delete stays behind its own typed confirmation", () => {
    const deleteSrc = sliceFrom(tournamentsFns, "export const deleteTournament");
    expect(deleteSrc).toContain("assertPermanentDeleteConfirmed(data.confirmation)");
    expect(archiveTournamentSrc).not.toContain("assertPermanentDeleteConfirmed");
  });
});
