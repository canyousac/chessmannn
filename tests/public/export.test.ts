import { describe, expect, it } from "vitest";
import { escapeCsvCell, toCsv } from "@/lib/export/csv";
import {
  buildExport,
  exportCrossTable,
  exportPairings,
  exportPlayers,
  exportResults,
  exportStandings,
  type ExportDataset,
  type ExportFormat,
} from "@/lib/export/tournament-export";
import { snapshotFixture } from "./fixtures";

const snapshot = snapshotFixture();
const args = {
  snapshot,
  standings: snapshot.standings,
  crossTable: snapshot.crossTable,
};

describe("csv serializer", () => {
  it("quotes separators, quotes and newlines", () => {
    expect(escapeCsvCell("Bob, Jr")).toBe('"Bob, Jr"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("a\nb")).toBe('"a\nb"');
  });

  it("neutralizes spreadsheet formula injection", () => {
    expect(escapeCsvCell("=cmd()")).toBe("'=cmd()");
    expect(escapeCsvCell("+1")).toBe("'+1");
  });

  it("renders null and undefined as empty cells", () => {
    expect(toCsv(["a", "b"], [[null, undefined]])).toBe("a,b\r\n,");
  });
});

describe("tournament exports", () => {
  it("exports players without PII", () => {
    const file = exportPlayers(snapshot, "csv");
    expect(file.filename).toBe("spring-open-players.csv");
    expect(file.mime).toBe("text/csv");
    expect(file.content.split("\r\n")[0]).toBe(
      "seed,player_id,name,registration_number,rating,federation,is_active",
    );
    expect(file.content).not.toMatch(/@|email|phone/i);
    // the "=Carol" name is escaped, "Bob, Jr" is quoted
    expect(file.content).toContain("'=Carol");
    expect(file.content).toContain('"Bob, Jr"');
  });

  it("exports only publicly visible pairings", () => {
    const rows = exportPairings(snapshot, "csv").content.split("\r\n").slice(1);
    expect(rows).toHaveLength(4); // 2 rounds x 2 boards; round 3 is unpublished
    expect(rows.every((r) => !r.startsWith("3,"))).toBe(true);
  });

  it("exports results with complementary scores", () => {
    const parsed = JSON.parse(exportResults(snapshot, "json").content);
    const draw = parsed.results.find((r: { result_code: string }) => r.result_code === "draw");
    expect(draw.white_score).toBe(0.5);
    expect(draw.black_score).toBe(0.5);
    const pending = parsed.results.find((r: { result_code: null }) => r.result_code === null);
    expect(pending.white_score).toBeNull();
    expect(pending.black_score).toBeNull();
  });

  it("exports standings with combined tie-breaks and round columns", () => {
    const csv = exportStandings(snapshot, snapshot.standings, "csv");
    const header = csv.content.split("\r\n")[0].split(",");
    expect(header).toEqual(["#", "Player", "Pts.", "TB", "1", "2", "3"]);
    expect(csv.content.split("\r\n")).toHaveLength(1 + snapshot.standings.rows.length);
  });

  it("exports a cross table with one column per round", () => {
    const csv = exportCrossTable(snapshot, snapshot.crossTable, "csv");
    const header = csv.content.split("\r\n")[0].split(",");
    expect(header).toEqual(["name", "registration_number", "rating", "R1", "R2", "total"]);
  });

  it("produces valid JSON for every dataset", () => {
    const datasets: ExportDataset[] = [
      "players",
      "pairings",
      "results",
      "standings",
      "cross-table",
    ];
    for (const dataset of datasets) {
      const file = buildExport(dataset, "json", args);
      expect(file.mime).toBe("application/json");
      expect(file.filename).toBe(`spring-open-${dataset}.json`);
      expect(() => JSON.parse(file.content)).not.toThrow();
      expect(JSON.parse(file.content).tournament).toBe("spring-open");
    }
  });

  it("dispatches every dataset/format pair to a non-empty file", () => {
    const datasets: ExportDataset[] = [
      "players",
      "pairings",
      "results",
      "standings",
      "cross-table",
    ];
    const formats: ExportFormat[] = ["csv", "json"];
    for (const dataset of datasets) {
      for (const format of formats) {
        expect(buildExport(dataset, format, args).content.length).toBeGreaterThan(0);
      }
    }
  });

  it("is independent of any UI module", async () => {
    const source = await import("node:fs/promises").then((fs) =>
      fs.readFile("src/lib/export/tournament-export.ts", "utf8"),
    );
    expect(source).not.toMatch(/from "react"|@\/components/);
  });
});
