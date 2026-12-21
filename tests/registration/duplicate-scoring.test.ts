import { describe, expect, it } from "vitest";

import {
  DUPLICATE_SIGNAL_WEIGHTS,
  applyDuplicatePolicy,
  levenshtein,
  nameSimilarity,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  scoreCandidate,
  scoreDuplicates,
  type DuplicateCandidate,
} from "@/lib/registration";

const SUBJECT = {
  fullName: "Magnus Carlsen",
  email: "Magnus@Example.com",
  phone: "+47 912 345 678",
  dob: "1990-11-30",
  rating: 2830,
  federation: "NOR",
  club: "Offerspill",
  externalId: "1503014",
};

const candidate = (overrides: Partial<DuplicateCandidate> = {}): DuplicateCandidate => ({
  id: "c1",
  ...overrides,
});

describe("normalization helpers", () => {
  it("folds case, diacritics and token order in names", () => {
    expect(normalizeName("Magnus Carlsen")).toBe("carlsen magnus");
    expect(normalizeName("carlsen,  MAGNUS")).toBe("carlsen magnus");
    expect(normalizeName("Jánós Réti")).toBe("janos reti");
    expect(normalizeName(null)).toBe("");
  });

  it("normalizes email and phone", () => {
    expect(normalizeEmail(" A@B.COM ")).toBe("a@b.com");
    expect(normalizePhone("+47 912 345 678")).toBe("912345678");
    expect(normalizePhone("0047912345678")).toBe("912345678");
    expect(normalizePhone("12345")).toBe("12345");
    expect(normalizePhone(null)).toBe("");
  });

  it("computes symmetric edit distance and similarity", () => {
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("abc", "abc")).toBe(0);
    expect(levenshtein("", "abc")).toBe(3);
    expect(levenshtein("abc", "")).toBe(3);
    expect(levenshtein("abc", "abd")).toBe(levenshtein("abd", "abc"));
    expect(nameSimilarity("carlsen magnus", "carlsen magnus")).toBe(1);
    expect(nameSimilarity("", "abc")).toBe(0);
    expect(nameSimilarity("carlsen magnus", "carlson magnus")).toBeGreaterThan(0.9);
  });
});

describe("duplicate scoring", () => {
  it("scores an identical candidate at 1 with exact confidence", () => {
    const match = scoreCandidate(SUBJECT, candidate({ ...SUBJECT }));
    expect(match.score).toBe(1);
    expect(match.confidence).toBe("exact");
    expect(match.matchedFields.map((field) => field.signal)).toContain("external_id");
    expect(match.reason).toMatch(/^Matches on /);
  });

  it("returns no match for an unrelated candidate", () => {
    const match = scoreCandidate(
      SUBJECT,
      candidate({ fullName: "Judit Polgar", email: "judit@example.org" }),
    );
    expect(match.score).toBe(0);
    expect(match.confidence).toBe("none");
    expect(match.matchedFields).toHaveLength(0);
    expect(match.reason).toBe("No matching fields");
  });

  it("treats email plus a name match as exact", () => {
    const match = scoreCandidate(
      { fullName: SUBJECT.fullName, email: SUBJECT.email },
      candidate({ fullName: "MAGNUS CARLSEN", email: "magnus@example.com" }),
    );
    expect(match.confidence).toBe("exact");
  });

  it("recognises fuzzy names above the threshold only", () => {
    const close = scoreCandidate(
      { fullName: "Magnus Carlsen" },
      candidate({ fullName: "Magnus Carlson" }),
    );
    expect(close.matchedFields.map((field) => field.signal)).toEqual(["name_fuzzy"]);
    expect(close.matchedFields[0]!.similarity).toBeLessThan(1);

    const far = scoreCandidate(
      { fullName: "Magnus Carlsen" },
      candidate({ fullName: "Hikaru Nakamura" }),
    );
    expect(far.matchedFields).toHaveLength(0);

    const strict = scoreCandidate(
      { fullName: "Magnus Carlsen" },
      candidate({ fullName: "Magnus Carlson" }),
      { fuzzyNameThreshold: 0.99 },
    );
    expect(strict.matchedFields).toHaveLength(0);
  });

  it("never double counts exact and fuzzy name signals", () => {
    const match = scoreCandidate(
      { fullName: "Magnus Carlsen" },
      candidate({ fullName: "carlsen magnus" }),
    );
    expect(match.matchedFields.map((field) => field.signal)).toEqual(["name_exact"]);
  });

  it("ignores blank, null and too-short signals", () => {
    const match = scoreCandidate(
      {
        fullName: "",
        email: null,
        phone: "12345",
        dob: null,
        rating: null,
        club: "",
        federation: undefined,
      },
      candidate({ fullName: "", email: null, phone: "12345", dob: null, rating: null, club: "" }),
    );
    expect(match.matchedFields).toHaveLength(0);
  });

  it("weights external ID and email above soft signals", () => {
    expect(DUPLICATE_SIGNAL_WEIGHTS.external_id).toBeGreaterThan(DUPLICATE_SIGNAL_WEIGHTS.email);
    expect(DUPLICATE_SIGNAL_WEIGHTS.email).toBeGreaterThan(DUPLICATE_SIGNAL_WEIGHTS.phone);
    expect(DUPLICATE_SIGNAL_WEIGHTS.rating).toBeGreaterThan(DUPLICATE_SIGNAL_WEIGHTS.club);
    expect(DUPLICATE_SIGNAL_WEIGHTS.club).toBeGreaterThan(DUPLICATE_SIGNAL_WEIGHTS.federation);
  });

  it("sorts matched fields by contribution, descending", () => {
    const match = scoreCandidate(SUBJECT, candidate({ ...SUBJECT }));
    const contributions = match.matchedFields.map((field) => field.contribution);
    expect([...contributions].sort((a, b) => b - a)).toEqual(contributions);
  });

  it("filters by threshold, sorts best first and honours the limit", () => {
    const report = scoreDuplicates(SUBJECT, [
      candidate({ id: "weak", federation: "NOR" }),
      candidate({ id: "strong", ...SUBJECT }),
      candidate({ id: "medium", email: SUBJECT.email }),
    ]);
    expect(report.matches.map((match) => match.candidateId)).toEqual(["strong", "medium"]);
    expect(report.best?.candidateId).toBe("strong");
    expect(report.highestConfidence).toBe("exact");

    const limited = scoreDuplicates(
      SUBJECT,
      [candidate({ id: "strong", ...SUBJECT }), candidate({ id: "medium", email: SUBJECT.email })],
      { limit: 1 },
    );
    expect(limited.matches).toHaveLength(1);

    const everything = scoreDuplicates(SUBJECT, [candidate({ id: "weak", federation: "NOR" })], {
      threshold: 0,
    });
    expect(everything.matches).toHaveLength(1);
    expect(everything.highestConfidence).toBe("low");
  });

  it("breaks score ties deterministically by candidate id", () => {
    const candidates = [candidate({ id: "b", ...SUBJECT }), candidate({ id: "a", ...SUBJECT })];
    expect(scoreDuplicates(SUBJECT, candidates).matches.map((match) => match.candidateId)).toEqual([
      "a",
      "b",
    ]);
  });

  it("handles an empty candidate list", () => {
    const report = scoreDuplicates(SUBJECT, []);
    expect(report.matches).toHaveLength(0);
    expect(report.best).toBeNull();
    expect(report.highestConfidence).toBe("none");
  });

  it("is deterministic and does not mutate its inputs", () => {
    const candidates = [candidate({ id: "x", ...SUBJECT })];
    const snapshot = structuredClone({ SUBJECT, candidates });
    const first = scoreDuplicates(SUBJECT, candidates);
    const second = scoreDuplicates(SUBJECT, candidates);
    expect(first).toEqual(second);
    expect({ SUBJECT, candidates }).toEqual(snapshot);
    expect(Object.isFrozen(first.matches)).toBe(true);
  });

  it("maps reports onto the form duplicate policy", () => {
    const exact = scoreDuplicates(SUBJECT, [candidate({ id: "x", ...SUBJECT })]);
    const soft = scoreDuplicates(SUBJECT, [
      candidate({ id: "y", fullName: SUBJECT.fullName, dob: SUBJECT.dob }),
    ]);
    const none = scoreDuplicates(SUBJECT, []);

    expect(applyDuplicatePolicy("block", exact)).toBe("block");
    expect(applyDuplicatePolicy("block", soft)).toBe("warn");
    expect(applyDuplicatePolicy("warn", exact)).toBe("warn");
    expect(applyDuplicatePolicy("allow", exact)).toBe("accept");
    expect(applyDuplicatePolicy("block", none)).toBe("accept");
  });

  it("stays linear over candidates", () => {
    const many = Array.from({ length: 2000 }, (_, index) =>
      candidate({ id: `c${index}`, fullName: `Player ${index}`, email: `p${index}@example.com` }),
    );
    const report = scoreDuplicates({ fullName: "Player 1999", email: "p1999@example.com" }, many);
    expect(report.best?.candidateId).toBe("c1999");
  });
});
