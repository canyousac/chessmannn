import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  FIDE_IMPORT_MAX_ZIP_BYTES,
  FIDE_IMPORT_MIN_ROWS,
  canActivateImport,
  defaultListPeriod,
  isValidListPeriod,
  validateFideZipFile,
} from "@/lib/player-lookup/fide-import";
import { parseFideZip } from "@/lib/player-lookup/fide-zip";

// Build header and rows with fixed column widths so every value sits exactly
// under its header label, like the real FIDE list.
const COLS: [string, number][] = [
  ["ID Number", 11],
  ["Name", 34],
  ["Fed", 5],
  ["Sex", 4],
  ["Tit", 5],
  ["WTit", 5],
  ["OTit", 5],
  ["FOA", 6],
  ["SRtng", 6],
  ["RRtng", 6],
  ["BRtng", 6],
  ["B-day", 6],
  ["Flag", 4],
];
const HEADER = COLS.map(([label, w]) => label.padEnd(w)).join("");
function makeRow(values: string[]): string {
  return values.map((v, i) => v.padEnd(COLS[i]![1])).join("");
}
const ROW1 = makeRow([
  "5000017",
  "Anand, Viswanathan",
  "IND",
  "M",
  "g",
  "",
  "",
  "",
  "2751",
  "2701",
  "2765",
  "1969",
  "",
]);
const ROW2 = makeRow([
  "1503014",
  "Carlsen, Magnus",
  "NOR",
  "M",
  "g",
  "",
  "",
  "",
  "2839",
  "2839",
  "2887",
  "1990",
  "",
]);

function makeZip(txt: string, name = "players_list.txt"): Blob {
  const zipped = zipSync({ [name]: strToU8(txt) });
  return new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" });
}

describe("validateFideZipFile", () => {
  it("rejects non-ZIP files", () => {
    expect(validateFideZipFile({ name: "players_list.txt", size: 1000 })).toMatch(/ZIP/);
  });
  it("rejects oversized files", () => {
    expect(
      validateFideZipFile({ name: "players_list.zip", size: FIDE_IMPORT_MAX_ZIP_BYTES + 1 }),
    ).toMatch(/MB/);
  });
  it("rejects empty files", () => {
    expect(validateFideZipFile({ name: "players_list.zip", size: 0 })).toMatch(/empty/);
  });
  it("accepts the official ZIP shape", () => {
    expect(validateFideZipFile({ name: "players_list.zip", size: 42.76 * 1024 * 1024 })).toBeNull();
  });
});

describe("isValidListPeriod", () => {
  it("accepts a real past date", () => {
    expect(isValidListPeriod("2026-10-01")).toBe(true);
  });
  it("rejects malformed values", () => {
    expect(isValidListPeriod("10/2026")).toBe(false);
    expect(isValidListPeriod("2026-13-01")).toBe(false);
    expect(isValidListPeriod("2026-02-30")).toBe(false);
  });
  it("rejects future dates", () => {
    expect(isValidListPeriod("2999-01-01")).toBe(false);
  });
  it("defaults to the first of the current month", () => {
    expect(defaultListPeriod(new Date(Date.UTC(2026, 9, 24)))).toBe("2026-10-01");
  });
});

describe("canActivateImport (mirrors the SQL activation guard)", () => {
  it("refuses lists below the minimum row count", () => {
    expect(canActivateImport(0, FIDE_IMPORT_MIN_ROWS - 1)).toMatch(/minimum/);
  });
  it("refuses a list that shrinks the live data by more than 20%", () => {
    expect(canActivateImport(400_000, 300_000)).toMatch(/shrink/);
  });
  it("allows a healthy replacement", () => {
    expect(canActivateImport(400_000, 410_000)).toBeNull();
    expect(canActivateImport(0, 150_000)).toBeNull();
  });
});

describe("parseFideZip", () => {
  it("parses rows from a valid archive in batches", async () => {
    const batches: number[] = [];
    const result = await parseFideZip(
      makeZip(`${HEADER}\n${ROW1}\n${ROW2}\n`),
      async (rows) => {
        batches.push(rows.length);
      },
      { batchSize: 1 },
    );
    expect(result.rowsSent).toBe(2);
    expect(result.rowsRejected).toBe(0);
    expect(batches).toEqual([1, 1]);
  });

  it("counts malformed rows as rejected without failing the import", async () => {
    const result = await parseFideZip(
      makeZip(`${HEADER}\n${ROW1}\nnot-a-player-row\n`),
      async () => {},
    );
    expect(result.rowsSent).toBe(1);
    expect(result.rowsRejected).toBe(1);
  });

  it("rejects an archive without a TXT entry", async () => {
    await expect(parseFideZip(makeZip("hello", "readme.pdf"), async () => {})).rejects.toThrow(
      /No TXT file/,
    );
  });

  it("rejects an archive whose header is not the FIDE list", async () => {
    await expect(parseFideZip(makeZip("just some text\n"), async () => {})).rejects.toThrow(
      /FIDE rating list/,
    );
  });

  it("rejects invalid archives", async () => {
    const notAZip = new Blob([strToU8("this is not a zip file at all")]);
    await expect(parseFideZip(notAZip, async () => {})).rejects.toThrow();
  });

  it("aborts when the decompressed size exceeds the cap (ZIP-bomb guard)", async () => {
    await expect(
      parseFideZip(makeZip(`${HEADER}\n${ROW1}\n`), async () => {}, { maxTxtBytes: 10 }),
    ).rejects.toThrow(/larger/);
  });
});
