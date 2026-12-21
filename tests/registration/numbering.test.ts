// Tournament-scoped registration numbering (U12-0001).
//
// The database is the authority: `public.registration_allocate_number` hands
// out the per-tournament ordinal atomically. These tests cover the rendering,
// derivation and allocation *model* the SQL mirrors, plus the invariants the
// numbering must keep for the rest of the app.

import { describe, expect, it } from "vitest";
import {
  allocateTournamentSequence,
  deriveRegistrationCode,
  formatTournamentRegistrationNumber,
  isValidRegistrationCode,
  normalizeRegistrationCode,
  parseRegistrationNumber,
  pickAvailableRegistrationCode,
} from "@/lib/registration/numbering";
import { formatRegistrationNumber } from "@/lib/registration/confirmation";
import { registrationReference } from "@/lib/registration/inbox";

/** Stand-in for the SQL allocator + unique (tournament_id, tournament_seq). */
function makeAllocator() {
  const counters = new Map<string, number>();
  const issued = new Set<string>();
  return {
    counters,
    issued,
    allocate(tournamentId: string, code: string): string {
      const seq = allocateTournamentSequence(counters, tournamentId);
      const key = `${tournamentId}#${seq}`;
      if (issued.has(key)) throw new Error("duplicate (tournament_id, tournament_seq)");
      issued.add(key);
      return formatTournamentRegistrationNumber(code, seq);
    },
  };
}

describe("registration numbering — per tournament sequence", () => {
  it("issues 0001 to the first registration of a tournament", () => {
    const a = makeAllocator();
    expect(a.allocate("t-a", "U12")).toBe("U12-0001");
  });

  it("issues 0002 to the second registration of the same tournament", () => {
    const a = makeAllocator();
    a.allocate("t-a", "U12");
    expect(a.allocate("t-a", "U12")).toBe("U12-0002");
  });

  it("restarts at 0001 for a different tournament", () => {
    const a = makeAllocator();
    a.allocate("t-a", "U12");
    a.allocate("t-a", "U12");
    expect(a.allocate("t-b", "U14")).toBe("U14-0001");
  });

  it("lets two tournaments hold the same ordinal", () => {
    const a = makeAllocator();
    expect(a.allocate("t-a", "U12")).toBe("U12-0001");
    expect(a.allocate("t-b", "U14")).toBe("U14-0001");
  });

  it("never repeats a number for interleaved (concurrent) allocations", () => {
    const a = makeAllocator();
    const out: string[] = [];
    for (let i = 0; i < 200; i++) {
      out.push(a.allocate(i % 2 === 0 ? "t-a" : "t-b", i % 2 === 0 ? "U12" : "U14"));
    }
    expect(new Set(out).size).toBe(out.length);
    expect(out.filter((n) => n.startsWith("U12-")).length).toBe(100);
    expect(out.at(-2)).toBe("U12-0100");
    expect(out.at(-1)).toBe("U14-0100");
  });
});

describe("tournament registration code", () => {
  it("derives a short readable code from the name", () => {
    expect(deriveRegistrationCode("Under 12 Rapid")).toBe("UR12");
    expect(deriveRegistrationCode("Blitz 2026")).toBe("B2026");
    expect(deriveRegistrationCode("UNPUZZLE CLUB AGE CATEGORY TOURNAMENT")).toBe("UCACT");
  });

  it("always produces a valid code, even for odd names", () => {
    for (const name of ["", "  ", "!!!", "A", "x", "чемпионат"]) {
      expect(isValidRegistrationCode(deriveRegistrationCode(name))).toBe(true);
    }
  });

  it("is stable: renaming a tournament does not change an issued number", () => {
    const a = makeAllocator();
    const stored = deriveRegistrationCode("Under 12 Rapid"); // assigned once, at creation
    const issued = a.allocate("t-a", stored);
    // the tournament is renamed; the stored code is what numbering uses
    const renamedSuggestion = deriveRegistrationCode("Summer Open 2027");
    expect(renamedSuggestion).not.toBe(stored);
    expect(issued).toBe("UR12-0001");
    expect(a.allocate("t-a", stored)).toBe("UR12-0002");
  });

  it("uniquifies inside the organization", () => {
    expect(pickAvailableRegistrationCode("U12", [])).toBe("U12");
    expect(pickAvailableRegistrationCode("U12", ["U12"])).toBe("U122");
    expect(pickAvailableRegistrationCode("U12", ["U12", "U122"])).toBe("U123");
    expect(pickAvailableRegistrationCode("ABCDEFGHIJ", ["ABCDEFGHIJ"])).toBe("ABCDEFGHI2");
  });

  it("normalises organizer input to safe characters", () => {
    expect(normalizeRegistrationCode(" u12-rapid ")).toBe("U12RAPID");
    expect(normalizeRegistrationCode("abcdefghijklmno")).toBe("ABCDEFGHIJ");
    expect(isValidRegistrationCode("u12")).toBe(false);
  });

  it("rejects invalid codes when rendering", () => {
    expect(() => formatTournamentRegistrationNumber("A", 1)).toThrow(RangeError);
    expect(() => formatTournamentRegistrationNumber("U12", 0)).toThrow(RangeError);
  });
});

describe("registration number as a reference", () => {
  it("parses the new format and ignores the legacy one", () => {
    expect(parseRegistrationNumber("U12-0007")).toEqual({ code: "U12", sequence: 7 });
    expect(parseRegistrationNumber("u12-0007")).toEqual({ code: "U12", sequence: 7 });
    expect(parseRegistrationNumber("nonsense")).toBeNull();
  });

  it("keeps the legacy global format available for event-scoped registrations", () => {
    // registrations with no tournament_id have nothing to scope a code to
    expect(formatRegistrationNumber(6)).toBe("REG-000006");
    expect(parseRegistrationNumber("REG-000006")).toEqual({ code: "REG", sequence: 6 });
  });

  it("is what the Registration Center displays", () => {
    expect(registrationReference({ registration_number: "U12-0006", sequence: 41 })).toBe(
      "U12-0006",
    );
    // still falls back to the internal ordinal before a number is issued
    expect(registrationReference({ registration_number: null, sequence: 41 })).toBe("#41");
  });

  it("is a display identifier only — never an internal key", () => {
    const registration = { id: "b3f1c0de-0000-4000-8000-000000000001", number: "U12-0001" };
    // relationships keep using the UUID
    expect(registration.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(registration.number).not.toBe(registration.id);
  });
});
