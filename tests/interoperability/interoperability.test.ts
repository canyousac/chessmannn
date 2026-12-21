import { describe, expect, it } from "vitest";
import {
  csvProvider,
  detectFormatFromFilename,
  exportableFormats,
  getProvider,
  importableFormats,
  jsonProvider,
  listProviders,
  normalizeForComparison,
  snapshotToCanonical,
  trfProvider,
  validateCanonical,
  canonicalToStandingsInput,
} from "@/lib/interoperability";
import {
  TRF_PLAYER_CODE,
  TRF_PLAYER_SPANS,
  TRF_ROUND_START,
  TRF_ROUND_WIDTH,
  blankLine,
  finishLine,
  roundSpan,
  writeSpan,
} from "@/lib/interoperability/trf/spec";
import { computeStandings } from "@/services/standings/standings.functions";
import { snapshotFixture } from "../public/fixtures";

const snapshot = snapshotFixture();
const document = snapshotToCanonical(snapshot, { city: "Oslo", federation: "NOR" });

interface ForeignPlayer {
  start: number;
  name: string;
  rating: number;
  fed: string;
  points: number;
  rank: number;
  blocks: Array<{ opp: number; color: "w" | "b" | "-"; result: string }>;
}

/** Builds a spec-positioned TRF without any Gambit `XX*` extension lines. */
function foreignFile(players: readonly ForeignPlayer[]): string {
  const rounds = Math.max(...players.map((p) => p.blocks.length));
  const lines = ["012 Foreign Open", `062 ${players.length}`, `XXR ${rounds}`];
  for (const p of players) {
    const buffer = blankLine(TRF_ROUND_START - 1 + rounds * TRF_ROUND_WIDTH);
    writeSpan(buffer, TRF_PLAYER_SPANS.code, TRF_PLAYER_CODE);
    writeSpan(buffer, TRF_PLAYER_SPANS.startNumber, String(p.start), "right");
    writeSpan(buffer, TRF_PLAYER_SPANS.name, p.name);
    writeSpan(buffer, TRF_PLAYER_SPANS.rating, String(p.rating), "right");
    writeSpan(buffer, TRF_PLAYER_SPANS.federation, p.fed);
    writeSpan(buffer, TRF_PLAYER_SPANS.points, p.points.toFixed(1), "right");
    writeSpan(buffer, TRF_PLAYER_SPANS.rank, String(p.rank), "right");
    p.blocks.forEach((b, i) => {
      const spans = roundSpan(i);
      writeSpan(buffer, spans.opponent, String(b.opp).padStart(4, "0"), "right");
      writeSpan(buffer, spans.color, b.color);
      writeSpan(buffer, spans.result, b.result);
    });
    lines.push(finishLine(buffer));
  }
  return `${lines.join("\n")}\n`;
}

describe("format registry", () => {
  it("exposes every provider through one contract", () => {
    for (const provider of listProviders()) {
      expect(typeof provider.export).toBe("function");
      expect(typeof provider.import).toBe("function");
      expect(typeof provider.validate).toBe("function");
      expect(provider.extension.length).toBeGreaterThan(0);
      expect(getProvider(provider.format)).toBe(provider);
    }
  });

  it("advertises capabilities honestly", () => {
    expect(importableFormats()).toEqual(["trf", "json"]);
    expect(exportableFormats()).toEqual(["trf", "json", "csv"]);
  });

  it("rejects formats that have no provider", () => {
    expect(() => getProvider("trfx")).toThrow(/Unsupported/);
  });

  it("guesses the format from a filename", () => {
    expect(detectFormatFromFilename("spring-open.TRF")).toBe("trf");
    expect(detectFormatFromFilename("a.json")).toBe("json");
    expect(detectFormatFromFilename("a.csv")).toBe("csv");
    expect(detectFormatFromFilename("a.pgn")).toBeNull();
  });
});

describe("canonical document", () => {
  it("carries every player and visible round", () => {
    expect(document.players).toHaveLength(snapshot.players.length);
    expect(document.rounds.map((r) => r.round_number)).toEqual(
      snapshot.rounds.map((r) => r.round_number),
    );
    expect(document.players.map((p) => p.start_number)).toEqual([1, 2, 3, 4]);
  });

  it("validates clean", () => {
    expect(validateCanonical(document).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("feeds the unchanged standings engine, scoring every visible game", () => {
    const recomputed = computeStandings(
      canonicalToStandingsInput(document, snapshot.standings.tiebreakOrder),
    );
    expect(recomputed.rows).toHaveLength(document.players.length);
    expect(recomputed.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    const expectedTotal = document.rounds
      .filter((r) => r.is_scored)
      .flatMap((r) => r.games)
      .reduce((sum, g) => sum + (g.white_score === null ? 0 : g.is_bye ? g.white_score : 1), 0);
    expect(recomputed.rows.reduce((sum, r) => sum + r.score, 0)).toBe(expectedTotal);
  });

  it("flags structural problems instead of throwing", () => {
    const broken = structuredClone(document);
    broken.players[1].start_number = broken.players[0].start_number;
    broken.players[2].rating = 9999;
    broken.rounds[0].games[0].black_id = broken.rounds[0].games[0].white_id;
    const codes = validateCanonical(broken).map((i) => i.code);
    expect(codes).toContain("duplicate_start_number");
    expect(codes).toContain("invalid_rating");
    expect(codes).toContain("self_pairing");
  });
});

describe("TRF export", () => {
  const { files, report } = trfProvider.export(document);
  const content = files[0].content;
  const playerLines = content.split("\n").filter((l) => l.startsWith("001"));

  it("writes one file named after the slug", () => {
    expect(files).toHaveLength(1);
    expect(files[0].filename).toBe(`${snapshot.tournament.slug}.trf`);
    expect(report.ok).toBe(true);
    expect(report.counts.players).toBe(4);
  });

  it("emits the standard header codes", () => {
    expect(content).toMatch(/^012 /m);
    expect(content).toMatch(/^062 4$/m);
    expect(content).toMatch(/^022 Oslo$/m);
    expect(content).toMatch(/^032 NOR$/m);
  });

  it("places player fields in the FIDE columns", () => {
    const line = playerLines[0];
    expect(line.slice(0, 3)).toBe("001");
    expect(line.slice(4, 8).trim()).toBe("1");
    expect(line.slice(14, 47).trim()).toBe(document.players[0].name);
    expect(Number(line.slice(48, 52).trim())).toBe(document.players[0].rating);
  });

  it("writes a 10-column block per round with opponent, colour and result", () => {
    const line = playerLines[0];
    const block = line.slice(91, 101);
    expect(block.slice(0, 4)).toMatch(/^\d{4}$/);
    expect(["w", "b", "-"]).toContain(block[5]);
    expect(block[7]).toMatch(/[10=+\-HUZ ]/);
  });

  it("keeps byes and pending boards distinguishable", () => {
    const byeGame = document.rounds[1].games.find((g) => g.is_bye)!;
    const byePlayer = document.players.find((p) => p.id === byeGame.white_id)!;
    const line = playerLines.find((l) => Number(l.slice(4, 8)) === byePlayer.start_number)!;
    const block = line.slice(91 + 10, 101 + 10);
    expect(block.slice(0, 4)).toBe("0000");
    expect(["+", "H", "-", "U"]).toContain(block[7]);
  });
});

describe("TRF import", () => {
  const trf = trfProvider.export(document).files[0].content;

  it("round-trips a Gambit export byte-for-byte in meaning", () => {
    const outcome = trfProvider.import(trf);
    expect(outcome.report.errorCount).toBe(0);
    expect(outcome.document).not.toBeNull();
    expect(normalizeForComparison(outcome.document!)).toEqual(normalizeForComparison(document));
  });

  it("re-exports to identical text (idempotent round trip)", () => {
    const reimported = trfProvider.import(trf).document!;
    expect(
      trfProvider.export(reimported, { filenameStem: snapshot.tournament.slug }).files[0].content,
    ).toBe(trf);
  });

  it("preserves internal ids and tie-break values through the extension lines", () => {
    const reimported = trfProvider.import(trf).document!;
    expect(reimported.players.map((p) => p.id)).toEqual(document.players.map((p) => p.id));
    expect(reimported.tournament.tiebreak_order).toEqual(document.tournament.tiebreak_order);
    expect(reimported.standings[0].tiebreaks).toEqual(document.standings[0].tiebreaks);
  });

  it("imports a foreign TRF that has no Gambit extensions", () => {
    const foreign = foreignFile([
      {
        start: 1,
        name: "Player One",
        rating: 2000,
        fed: "NOR",
        points: 1,
        rank: 1,
        blocks: [{ opp: 2, color: "w", result: "1" }],
      },
      {
        start: 2,
        name: "Player Two",
        rating: 1900,
        fed: "SWE",
        points: 0,
        rank: 2,
        blocks: [{ opp: 1, color: "b", result: "0" }],
      },
    ]);
    const outcome = trfProvider.import(foreign);
    expect(outcome.report.errorCount).toBe(0);
    const doc = outcome.document!;
    expect(doc.tournament.name).toBe("Foreign Open");
    expect(doc.players.map((p) => p.id)).toEqual(["trf-1", "trf-2"]);
    expect(doc.players[0].federation).toBe("NOR");
    expect(doc.rounds[0].games[0].result_code).toBe("1-0");
    expect(doc.rounds[0].games[0].board_number).toBe(1);
  });

  it("reports asymmetric pairings", () => {
    const bad = foreignFile([
      {
        start: 1,
        name: "Player One",
        rating: 2000,
        fed: "",
        points: 1,
        rank: 1,
        blocks: [{ opp: 2, color: "w", result: "1" }],
      },
      {
        start: 2,
        name: "Player Two",
        rating: 1900,
        fed: "",
        points: 0,
        rank: 2,
        blocks: [{ opp: 3, color: "w", result: "0" }],
      },
    ]);
    const report = trfProvider.validate(bad);
    expect(report.issues.map((i) => i.code)).toContain("asymmetric_pairing");
    expect(report.ok).toBe(false);
  });

  it("reports colour conflicts", () => {
    const bad = foreignFile([
      {
        start: 1,
        name: "Player One",
        rating: 2000,
        fed: "",
        points: 1,
        rank: 1,
        blocks: [{ opp: 2, color: "w", result: "1" }],
      },
      {
        start: 2,
        name: "Player Two",
        rating: 1900,
        fed: "",
        points: 0,
        rank: 2,
        blocks: [{ opp: 1, color: "w", result: "0" }],
      },
    ]);
    expect(trfProvider.validate(bad).issues.map((i) => i.code)).toContain("colour_conflict");
  });

  it("fails cleanly on a file with no player lines", () => {
    const report = trfProvider.validate("012 Nothing here\n");
    expect(report.ok).toBe(false);
    expect(report.issues[0].code).toBe("no_players");
    expect(report.counts).toBeNull();
  });

  it("flags unknown result characters with the offending line", () => {
    const bad = foreignFile([
      {
        start: 1,
        name: "Player One",
        rating: 2000,
        fed: "",
        points: 1,
        rank: 1,
        blocks: [{ opp: 2, color: "w", result: "X" }],
      },
      {
        start: 2,
        name: "Player Two",
        rating: 1900,
        fed: "",
        points: 0,
        rank: 2,
        blocks: [{ opp: 1, color: "b", result: "0" }],
      },
    ]);
    const issue = trfProvider.validate(bad).issues.find((i) => i.code === "illegal_result");
    expect(issue?.line).toBe(4);
  });
});

describe("JSON interchange", () => {
  it("round-trips exactly", () => {
    const text = jsonProvider.export(document).files[0].content;
    const outcome = jsonProvider.import(text);
    expect(outcome.report.ok).toBe(true);
    expect(outcome.document).toEqual(document);
  });

  it("rejects malformed JSON and schema violations", () => {
    expect(jsonProvider.validate("{nope").issues[0].code).toBe("invalid_json");
    const bad = JSON.stringify({
      format_version: "gambit-tournament-1.0",
      tournament: {},
      players: [],
      rounds: [],
    });
    const report = jsonProvider.validate(bad);
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.code === "schema_violation")).toBe(true);
  });

  it("warns about a foreign format version but still imports", () => {
    const text = jsonProvider
      .export(document)
      .files[0].content.replace("gambit-tournament-1.0", "gambit-tournament-0.9");
    const outcome = jsonProvider.import(text);
    expect(outcome.document).not.toBeNull();
    expect(outcome.report.issues.some((i) => i.code === "format_version_mismatch")).toBe(true);
  });
});

describe("CSV export", () => {
  it("emits every dataset by default", () => {
    const { files, report } = csvProvider.export(document);
    expect(files.map((f) => f.filename)).toEqual([
      `${document.tournament.slug}-players.csv`,
      `${document.tournament.slug}-standings.csv`,
      `${document.tournament.slug}-cross-table.csv`,
      `${document.tournament.slug}-results.csv`,
      `${document.tournament.slug}-pairings.csv`,
      `${document.tournament.slug}-event-summary.csv`,
    ]);
    expect(report.ok).toBe(true);
    expect(report.files.every((f) => f.bytes > 0)).toBe(true);
  });

  it("honours a dataset subset and filename stem", () => {
    const { files } = csvProvider.export(document, {
      datasets: ["standings"],
      filenameStem: "fide-report",
    });
    expect(files.map((f) => f.filename)).toEqual(["fide-report-standings.csv"]);
    expect(files[0].content.split("\r\n")[0]).toContain("rank,name,rating,score");
  });

  it("guards against formula injection in player names", () => {
    const { files } = csvProvider.export(document, { datasets: ["players"] });
    expect(files[0].content).toContain("'=Carol");
  });

  it("is export-only and says so", () => {
    expect(csvProvider.import("a,b").report.issues[0].code).toBe("unsupported_operation");
    expect(csvProvider.validate("a,b").ok).toBe(false);
  });
});

describe("reports", () => {
  it("sorts errors before warnings and counts them", () => {
    const broken = structuredClone(document);
    broken.players[0].name = "";
    broken.players[1].federation = "NORWAY";
    const report = jsonProvider.export(broken).report;
    expect(report.issues[0].severity).toBe("error");
    expect(report.errorCount).toBeGreaterThan(0);
    expect(report.warningCount).toBeGreaterThan(0);
    expect(report.ok).toBe(false);
  });

  it("records source size on import", () => {
    const text = jsonProvider.export(document).files[0].content;
    expect(jsonProvider.import(text).report.sourceBytes).toBe(text.length);
  });
});
