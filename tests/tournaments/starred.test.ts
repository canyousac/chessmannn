import { describe, expect, it } from "vitest";
import { starredFirst, starredRowKey } from "@/lib/tournaments/starred";

const rows = [
  { key: starredRowKey("event", "e1"), createdAt: "2026-01-03" },
  { key: starredRowKey("tournament", "t1"), createdAt: "2026-01-02" },
  { key: starredRowKey("event", "e2"), createdAt: "2026-01-01" },
];

describe("starred rows", () => {
  it("pins starred rows to the top, keeping the newest-first order inside each group", () => {
    const starred = new Set([starredRowKey("tournament", "t1")]);
    const ordered = starredFirst(rows, (row) => starred.has(row.key));
    expect(ordered.map((row) => row.key)).toEqual([
      starredRowKey("tournament", "t1"),
      starredRowKey("event", "e1"),
      starredRowKey("event", "e2"),
    ]);
  });
  it("keeps several starred rows in their original relative order", () => {
    const starred = new Set([starredRowKey("event", "e2"), starredRowKey("tournament", "t1")]);
    const ordered = starredFirst(rows, (row) => starred.has(row.key));
    expect(ordered.map((row) => row.key)).toEqual([
      starredRowKey("tournament", "t1"),
      starredRowKey("event", "e2"),
      starredRowKey("event", "e1"),
    ]);
  });
  it("leaves the list untouched when nothing is starred", () => {
    const ordered = starredFirst(rows, () => false);
    expect(ordered.map((row) => row.key)).toEqual(rows.map((row) => row.key));
  });
});

import { applyManualOrder as manual } from "@/lib/tournaments/starred";
describe("applyManualOrder", () => {
  it("puts unplaced rows first, then placed rows by saved position", () => {
    const positions = new Map([
      ["c", 0],
      ["a", 1],
    ]);
    expect(manual(["a", "b", "c", "d"], (k) => k, positions)).toEqual(["b", "d", "c", "a"]);
  });
});
