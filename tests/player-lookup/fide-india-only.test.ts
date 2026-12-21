import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  FIDE_INTERNATIONAL_IMPORT_ENABLED,
  FIDE_IMPORT_MIN_ROWS,
  FIDE_IMPORT_MIN_ROWS_INDIA,
  isImportScopeEnabled,
  minRowsForScope,
  rowMatchesScope,
} from "@/lib/player-lookup/fide-import";
import { parseFideZip } from "@/lib/player-lookup/fide-zip";
import type { FideListRow } from "@/lib/player-lookup/fide-list";

// Column layout of the official combined list (players_list_foa.txt).
const COLS: [string, number][] = [
  ["ID Number", 15],
  ["Name", 61],
  ["Fed", 4],
  ["Sex", 4],
  ["Tit", 5],
  ["WTit", 5],
  ["OTit", 15],
  ["FOA", 4],
  ["SRtng", 6],
  ["SGm", 4],
  ["SK", 3],
  ["RRtng", 6],
  ["RGm", 4],
  ["Rk", 3],
  ["BRtng", 6],
  ["BGm", 4],
  ["BK", 3],
  ["B-day", 6],
  ["Flag", 4],
];
const HEADER = COLS.map(([label, w]) => label.padEnd(w)).join("");
const line = (id: string, name: string, fed: string) =>
  [
    id,
    name,
    fed,
    "M",
    "",
    "",
    "",
    "",
    "1800",
    "0",
    "20",
    "1700",
    "0",
    "20",
    "1650",
    "0",
    "20",
    "2001",
    "",
  ]
    .map((v, i) => v.padEnd(COLS[i]![1]))
    .join("");

const SAMPLE = [
  HEADER,
  line("5000017", "Anand, Viswanathan", "IND"),
  line("25059530", "Gukesh D", "IND"),
  line("1503014", "Carlsen, Magnus", "NOR"),
  line("2016192", "Nakamura, Hikaru", "USA"),
  line("46616543", "Player, No Federation", ""),
  line("5000017", "Anand, Viswanathan", "IND"), // duplicate FIDE ID
  "garbage line without an id",
  line("35009192", "Erigaisi Arjun", "ind"), // lower-case code still IND
].join("\n");

const zip = (txt: string) => new Blob([zipSync({ "players_list_foa.txt": strToU8(txt) })]);

async function collect(blob: Blob, onBatch?: (rows: FideListRow[]) => Promise<void>) {
  const rows: FideListRow[] = [];
  const result = await parseFideZip(
    blob,
    onBatch ??
      (async (batch) => {
        rows.push(...batch);
      }),
    { filter: (row) => rowMatchesScope(row, "IND"), batchSize: 2 },
  );
  return { rows, result };
}

describe("India-only FIDE import", () => {
  it("keeps only federation IND and never uploads other players", async () => {
    const { rows, result } = await collect(zip(SAMPLE));
    expect(rows.every((r) => r.federation?.toUpperCase() === "IND")).toBe(true);
    expect(rows.map((r) => r.fide_id)).toEqual([5000017, 25059530, 5000017, 35009192]);
    expect(result.rowsFiltered).toBe(3); // NOR, USA, missing federation
    expect(result.rowsRejected).toBe(1); // malformed line
  });

  it("treats a missing federation as not Indian", () => {
    expect(rowMatchesScope({ federation: null }, "IND")).toBe(false);
    expect(rowMatchesScope({ federation: "" }, "IND")).toBe(false);
    expect(rowMatchesScope({ federation: null }, "ALL")).toBe(true);
  });

  it("keeps FIDE IDs and federation intact", async () => {
    const { rows } = await collect(zip(SAMPLE));
    expect(rows[1]).toMatchObject({ fide_id: 25059530, name: "Gukesh D", federation: "IND" });
  });

  it("passes duplicate FIDE IDs through so the server collapses them", async () => {
    const { rows } = await collect(zip(SAMPLE));
    expect(rows.filter((r) => r.fide_id === 5000017)).toHaveLength(2);
  });

  it("fails the whole import when a batch upload fails", async () => {
    await expect(
      collect(zip(SAMPLE), async () => {
        throw new Error("network down");
      }),
    ).rejects.toThrow("network down");
  });

  it("keeps the international mode blocked and India enabled", () => {
    expect(FIDE_INTERNATIONAL_IMPORT_ENABLED).toBe(false);
    expect(isImportScopeEnabled("ALL")).toBe(false);
    expect(isImportScopeEnabled("IND")).toBe(true);
  });

  it("uses a 10,000-row minimum for India and keeps 100,000 for the full list", () => {
    expect(minRowsForScope("IND")).toBe(FIDE_IMPORT_MIN_ROWS_INDIA);
    expect(FIDE_IMPORT_MIN_ROWS_INDIA).toBe(10_000);
    expect(minRowsForScope("ALL")).toBe(FIDE_IMPORT_MIN_ROWS);
  });
});

describe("start import failure messages", () => {
  it("names the safe-delete fix for code 21000", async () => {
    const { startImportFailureMessage } = await import("@/lib/player-lookup/fide-import");
    expect(startImportFailureMessage("21000").message).toContain("20261102000000");
    expect(startImportFailureMessage("23505").status).toBe(409);
    expect(startImportFailureMessage("XX999").message).toContain("XX999");
  });
});
