import { describe, expect, it } from "vitest";
import { buildCrossTable } from "@/services/crosstable/crossTable.functions";
import { fourPlayerSwiss, fivePlayerWithByes } from "./fixtures";

describe("buildCrossTable", () => {
  it("emits one cell per round per player", () => {
    const ct = buildCrossTable(fourPlayerSwiss());
    expect(ct.rounds).toEqual([1, 2, 3]);
    expect(ct.rows).toHaveLength(4);
    for (const row of ct.rows) expect(row.cells).toHaveLength(3);
  });

  it("annotates color and running score", () => {
    const ct = buildCrossTable(fourPlayerSwiss());
    const a = ct.rows.find((r) => r.player_id === "a")!;
    expect(a.cells[0].color).toBe("W");
    expect(a.cells[0].symbol).toBe("1");
    expect(a.cells[2].running).toBe(2.5);
  });

  it("marks byes distinctly", () => {
    const ct = buildCrossTable(fivePlayerWithByes());
    const e = ct.rows.find((r) => r.player_id === "e")!;
    expect(e.cells[0].is_bye).toBe(true);
    expect(e.cells[0].symbol).toBe("+");
  });

  it("sorts rows by score descending", () => {
    const ct = buildCrossTable(fourPlayerSwiss());
    for (let i = 1; i < ct.rows.length; i++) {
      expect(ct.rows[i - 1].score >= ct.rows[i].score).toBe(true);
    }
  });
});
