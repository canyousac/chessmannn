import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  isArchivedRecord,
  isTournamentEffectivelyArchived,
  eventRestoreStatusPatch,
  isLegacyArchivedEvent,
  matchesArchiveFilter,
  type ArchiveFilter,
} from "@/lib/archive/filter";

type Ev = { id: string; status: string; archived_at: string | null };
type T = {
  id: string;
  name: string;
  status: string;
  event_id: string | null;
  archived_at: string | null;
};

/** Mirrors the Tournaments page: rows visible under a filter. */
function visible(events: Ev[], tournaments: T[], filter: ArchiveFilter, search = "") {
  const term = search.toLowerCase();
  const ts = tournaments
    .filter((t) => t.name.toLowerCase().includes(term))
    .filter((t) =>
      matchesArchiveFilter(
        isTournamentEffectivelyArchived(
          t,
          events.find((e) => e.id === t.event_id),
        ),
        filter,
      ),
    );
  const evIds = new Set(
    events.filter((e) => matchesArchiveFilter(isArchivedRecord(e), filter)).map((e) => e.id),
  );
  for (const t of ts) if (t.event_id) evIds.add(t.event_id);
  return {
    events: [...evIds],
    standalone: ts.filter((t) => !t.event_id).map((t) => t.id),
    sections: ts.filter((t) => t.event_id).map((t) => t.id),
  };
}

const archive = <R extends { archived_at: string | null }>(r: R): R => ({
  ...r,
  archived_at: "2026-10-30T06:00:00Z",
});

const event: Ev = { id: "e1", status: "published", archived_at: null };
const sections: T[] = ["JIMMY", "UNDER 9", "UNDER 7"].map((name, i) => ({
  id: `t${i}`,
  name,
  status: "finished",
  event_id: "e1",
  archived_at: null,
}));

describe("event archive", () => {
  const archived = archive(event);

  it("keeps the event and every child status unchanged", () => {
    expect(archived.status).toBe("published");
    expect(sections.map((s) => s.status)).toEqual(["finished", "finished", "finished"]);
  });

  it("hides the event and its sections from the default listing", () => {
    const v = visible([archived], sections, "active");
    expect(v.events).toEqual([]);
    expect(v.sections).toEqual([]);
    expect(v.standalone).toEqual([]);
  });

  it("shows the event grouped with its sections in the Archived view", () => {
    const v = visible([archived], sections, "archived");
    expect(v.events).toEqual(["e1"]);
    expect(v.sections).toEqual(["t0", "t1", "t2"]);
  });

  it("restoring brings everything back with original statuses", () => {
    const restored = { ...archived, archived_at: null };
    const v = visible([restored], sections, "active");
    expect(restored.status).toBe("published");
    expect(v.events).toEqual(["e1"]);
    expect(v.sections).toHaveLength(3);
  });

  it("search does not resurface sections of an archived event", () => {
    expect(visible([archived], sections, "active", "under").sections).toEqual([]);
  });
});

describe("individual tournament archive", () => {
  it("hides only that tournament and keeps the event and siblings", () => {
    const ts = [archive(sections[0]), sections[1], sections[2]];
    const active = visible([event], ts, "active");
    expect(active.events).toEqual(["e1"]);
    expect(active.sections).toEqual(["t1", "t2"]);
    expect(ts[0].status).toBe("finished");
    expect(visible([event], ts, "archived").sections).toEqual(["t0"]);
  });
});

describe("legacy archived rows", () => {
  it("still count as archived", () => {
    expect(isArchivedRecord({ status: "archived", archived_at: null })).toBe(true);
  });
  it("are never restored with an inferred status", () => {
    const legacy = { status: "archived", archived_at: "2026-01-01T00:00:00Z" };
    expect(isLegacyArchivedEvent(legacy)).toBe(true);
    expect(eventRestoreStatusPatch(legacy, undefined)).toEqual({
      error: "legacy_status_required",
    });
  });
  it("restore with exactly the status the organizer chose", () => {
    const legacy = { status: "archived", archived_at: null };
    expect(eventRestoreStatusPatch(legacy, "draft")).toEqual({ status: "draft" });
    expect(eventRestoreStatusPatch(legacy, "published")).toEqual({ status: "published" });
    expect(eventRestoreStatusPatch(legacy, "completed")).toEqual({ status: "completed" });
  });
  it("flag-archived events keep their status even if a status is sent", () => {
    const flagged = { status: "draft", archived_at: "2026-10-30T06:00:00Z" };
    expect(isLegacyArchivedEvent(flagged)).toBe(false);
    expect(eventRestoreStatusPatch(flagged, "published")).toEqual({});
    expect(eventRestoreStatusPatch(flagged, undefined)).toEqual({});
  });
  it("legacy archived event sections stay out of the active list", () => {
    const legacyEvent: Ev = { id: "e1", status: "archived", archived_at: null };
    const v = visible([legacyEvent], sections, "active");
    expect(v.events).toEqual([]);
    expect(v.sections).toEqual([]);
    expect(visible([legacyEvent], sections, "archived").sections).toHaveLength(3);
  });
});

describe("unarchived draft and published records", () => {
  it("stay in the active list", () => {
    expect(isArchivedRecord({ status: "draft", archived_at: null })).toBe(false);
    expect(isArchivedRecord({ status: "published", archived_at: null })).toBe(false);
  });
});

describe("events with mixed Draft, Published and Closed sections", () => {
  const mixed: T[] = [
    { id: "d", name: "Draft U8", status: "draft", event_id: "e1", archived_at: null },
    { id: "p", name: "Open U10", status: "registration", event_id: "e1", archived_at: null },
    { id: "c", name: "Closed U12", status: "finished", event_id: "e1", archived_at: null },
  ];
  it("archiving the event hides every section and changes no status", () => {
    const ev = archive(event);
    expect(visible([ev], mixed, "active").sections).toEqual([]);
    expect(visible([ev], mixed, "archived").sections).toEqual(["d", "p", "c"]);
    expect(mixed.map((t) => t.status)).toEqual(["draft", "registration", "finished"]);
  });
  it("restoring the event returns every section with its own status", () => {
    const v = visible([{ ...archive(event), archived_at: null }], mixed, "active");
    expect(v.sections).toEqual(["d", "p", "c"]);
  });
});

describe("archived events never surface their sections as standalone tournaments", () => {
  it("in every filter and search", () => {
    const ev = archive(event);
    for (const f of ["active", "archived", "all"] as const) {
      expect(visible([ev], sections, f).standalone).toEqual([]);
      expect(visible([ev], sections, f, "under").standalone).toEqual([]);
    }
  });
});

describe("archived search", () => {
  const standalone: T[] = [
    { id: "s1", name: "Winter Blitz", status: "finished", event_id: null, archived_at: "x" },
    { id: "s2", name: "Spring Open", status: "running", event_id: null, archived_at: null },
  ];
  it("finds archived records only under Archived/All", () => {
    expect(visible([], standalone, "archived", "blitz").standalone).toEqual(["s1"]);
    expect(visible([], standalone, "active", "blitz").standalone).toEqual([]);
    expect(visible([], standalone, "all", "blitz").standalone).toEqual(["s1"]);
    expect(visible([], standalone, "archived", "spring").standalone).toEqual([]);
  });
});

describe("public results stay reachable after archiving", () => {
  const read = (p: string) => readFileSync(resolve(__dirname, "../../", p), "utf8");
  it("public tournament loading never filters on the archive flag", () => {
    const src = read("src/services/public/loadPublicTournament.server.ts");
    expect(src).not.toContain("archived_at");
    expect(src).toContain('.eq("is_public", true)');
  });
  it("restoreEvent refuses legacy rows without an explicit choice", () => {
    const src = read("src/services/events/events.functions.ts");
    const body = src.slice(
      src.indexOf("export const restoreEvent"),
      src.indexOf("export const restoreEvent") + 1800,
    );
    expect(body).toContain("eventRestoreStatusPatch(current, data.status)");
    expect(body).toContain("LEGACY_STATUS_REQUIRED_MESSAGE");
    expect(body).not.toContain("legacyEventRestoreStatus");
  });
});
