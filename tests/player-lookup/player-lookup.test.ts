import { describe, expect, it } from "vitest";
import { classifyQuery, isValidIdentifier } from "@/lib/player-lookup/query";
import { parseFideHeader, parseFideLine } from "@/lib/player-lookup/fide-list";
import { PROVIDERS, providerForFieldKey } from "@/lib/player-lookup/types";
import { adapterFor, mapFideRow, rateLimited } from "@/services/player-lookup/lookup.server";

const HEADER =
  "ID Number      Name                                                         Fed Sex Tit  WTit OTit           FOA SRtng SGm SK RRtng RGm Rk BRtng BGm BK B-day Flag ";

function line(fields: Record<string, string>): string {
  const layout = parseFideHeader(HEADER);
  const chars = Array.from({ length: 170 }, () => " ");
  for (const [k, v] of Object.entries(fields)) {
    const [a] = layout[k as keyof typeof layout];
    for (let i = 0; i < v.length; i++) chars[a + i] = v[i]!;
  }
  return chars.join("");
}

describe("query classification", () => {
  it("treats digits as an exact FIDE ID", () => {
    expect(classifyQuery("fide", "1503014")).toEqual({ kind: "id", value: "1503014" });
  });
  it("tokenizes a name search", () => {
    const q = classifyQuery("fide", "Magnus  Carlsen");
    expect(q.kind).toBe("name");
    if (q.kind === "name") expect(q.tokens).toEqual(["magnus", "carlsen"]);
  });
  it("waits for 3 characters before searching", () => {
    expect(classifyQuery("fide", "ma").kind).toBe("too_short");
  });
  it("rejects an invalid FIDE ID", () => {
    expect(classifyQuery("fide", "0123").kind).toBe("invalid");
    expect(classifyQuery("fide", "12345678901").kind).toBe("invalid");
  });
  it("rejects name search for providers without it", () => {
    expect(classifyQuery("aicf", "Anand").kind).toBe("invalid");
  });
  it("validates manual identifiers", () => {
    expect(isValidIdentifier("fide", "1503014")).toBe(true);
    expect(isValidIdentifier("fide", "15O3014")).toBe(false);
    expect(isValidIdentifier("aicf", "12345KAR2023")).toBe(true);
    expect(isValidIdentifier("ksca", "a b")).toBe(false);
  });
});

describe("providers", () => {
  it("only FIDE has a verified lookup source", () => {
    expect(PROVIDERS.fide.supportsLookup).toBe(true);
    expect(PROVIDERS.aicf.supportsLookup).toBe(false);
    expect(PROVIDERS.ksca.supportsLookup).toBe(false);
  });
  it("maps registration keys to providers", () => {
    expect(providerForFieldKey("fide_id")).toBe("fide");
    expect(providerForFieldKey("aicf_id")).toBe("aicf");
    expect(providerForFieldKey("ksca_id")).toBe("ksca");
    expect(providerForFieldKey("phone")).toBeNull();
  });
  it("AICF/KSCA adapters never return records", async () => {
    const res = await adapterFor("aicf", {} as never).search("12345");
    expect(res.status).toBe("unavailable");
  });
});

describe("FIDE list parsing", () => {
  it("parses a fixed-width row", () => {
    const layout = parseFideHeader(HEADER);
    const row = parseFideLine(
      line({
        id: "1503014",
        name: "Carlsen, Magnus",
        fed: "NOR",
        sex: "M",
        tit: "GM",
        std: "2823",
        rpd: "2827",
        blz: "2886",
        bday: "1990",
      }),
      layout,
    );
    expect(row).toEqual({
      fide_id: 1503014,
      name: "Carlsen, Magnus",
      federation: "NOR",
      sex: "M",
      title: "GM",
      std_rating: 2823,
      rapid_rating: 2827,
      blitz_rating: 2886,
      birth_year: 1990,
    });
  });
  it("leaves missing ratings and birth year empty", () => {
    const layout = parseFideHeader(HEADER);
    const row = parseFideLine(
      line({ id: "46616543", name: "Doe, Jane", fed: "IND", sex: "F" }),
      layout,
    );
    expect(row?.std_rating).toBeNull();
    expect(row?.birth_year).toBeNull();
    expect(row?.title).toBeNull();
  });
});

describe("FIDE adapter", () => {
  function fakeClient(result: { data: unknown; error: unknown }, calls: string[] = []) {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "limit", "eq", "ilike", "order"]) {
      b[m] = (...args: unknown[]) => {
        calls.push(`${m}:${JSON.stringify(args)}`);
        return b;
      };
    }
    b.then = (resolve: (v: unknown) => void) => resolve(result);
    return { from: () => b } as never;
  }

  it("returns verified results mapped from the list", async () => {
    const calls: string[] = [];
    const client = fakeClient(
      {
        data: [
          {
            fide_id: 1503014,
            name: "Carlsen, Magnus",
            federation: "NOR",
            sex: "M",
            title: "GM",
            std_rating: 2823,
            rapid_rating: null,
            blitz_rating: null,
            birth_year: 1990,
            list_period: "2026-10-01",
          },
        ],
        error: null,
      },
      calls,
    );
    const res = await adapterFor("fide", client).search("1503014");
    expect(calls).toContain('eq:["fide_id",1503014]');
    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      expect(res.results[0]!.externalId).toBe("1503014");
      expect(res.results[0]!.verification).toBe("verified");
      expect(res.results[0]!.sourceUrl).toBe("https://ratings.fide.com/profile/1503014");
    }
  });
  it("returns multiple name matches", async () => {
    const row = {
      fide_id: 1,
      name: "Kumar, A",
      federation: "IND",
      sex: "M",
      title: null,
      std_rating: null,
      rapid_rating: null,
      blitz_rating: null,
      birth_year: null,
      list_period: null,
    };
    const res = await adapterFor(
      "fide",
      fakeClient({ data: [row, { ...row, fide_id: 2 }], error: null }),
    ).search("kumar");
    expect(res.status === "ok" && res.results.length).toBe(2);
  });
  it("returns no results as an empty list", async () => {
    const res = await adapterFor("fide", fakeClient({ data: [], error: null })).search("zzzqqq");
    expect(res).toEqual({ status: "ok", results: [], coverage: null });
  });
  it("reports unavailable when the list is not loaded", async () => {
    const res = await adapterFor(
      "fide",
      fakeClient({ data: null, error: { code: "42P01", message: "missing" } }),
    ).search("anand");
    expect(res.status).toBe("unavailable");
  });
  it("reports errors for other failures", async () => {
    const res = await adapterFor(
      "fide",
      fakeClient({ data: null, error: { code: "XX000", message: "boom" } }),
    ).search("anand");
    expect(res.status).toBe("error");
  });
  it("rejects invalid IDs without querying", async () => {
    const calls: string[] = [];
    const res = await adapterFor("fide", fakeClient({ data: [], error: null }, calls)).search(
      "0999",
    );
    expect(res.status).toBe("invalid");
    expect(calls).toHaveLength(0);
  });
  it("maps a row without fabricating fields", () => {
    const r = mapFideRow({
      fide_id: "5",
      name: "X",
      federation: null,
      sex: null,
      title: null,
      std_rating: null,
      rapid_rating: null,
      blitz_rating: null,
      birth_year: null,
      list_period: null,
    });
    expect(r.federation).toBeNull();
    expect(r.ratings).toEqual({ standard: null, rapid: null, blitz: null });
  });
});

describe("rate limit", () => {
  it("allows 30 lookups per 10 seconds per caller", () => {
    const key = `t-${Math.random()}`;
    for (let i = 0; i < 30; i++) expect(rateLimited(key, 1000)).toBe(false);
    expect(rateLimited(key, 1000)).toBe(true);
    expect(rateLimited(key, 20_000)).toBe(false);
  });
});
