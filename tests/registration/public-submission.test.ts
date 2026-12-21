// Phase 2.4 — public registration submission helpers.

import { describe, expect, it } from "vitest";

import { normalizeFields } from "@/lib/registration/fieldRegistry";
import {
  buildReviewRows,
  hasRequiredSystemFields,
  projectRegistration,
} from "@/lib/registration/submission";
import { SlidingWindowRateLimiter } from "@/lib/registration/rate-limit";

const fields = normalizeFields([
  { key: "full_name", type: "text", label: "Full name", required: true },
  { key: "email", type: "email", label: "Email", required: true },
  { key: "rating", type: "rating", label: "Rating", required: false },
  {
    key: "section",
    type: "select",
    label: "Section",
    required: false,
    config: {
      options: [
        { value: "open", label: "Open" },
        { value: "u1600", label: "Under 1600" },
      ],
    },
  },
  {
    key: "coach_name",
    type: "text",
    label: "Coach name",
    required: false,
    config: { visibleWhen: { field: "section", operator: "equals", value: "u1600" } },
  },
]);

describe("projectRegistration", () => {
  it("projects and normalizes the reserved system columns", () => {
    const projection = projectRegistration({
      full_name: "  Magnus  Carlsen ",
      email: " Magnus@Example.COM ",
      rating: "2830",
      federation: "NOR",
    });

    expect(projection.fullName).toBe("Magnus  Carlsen");
    expect(projection.normalizedName).toBe(
      projectRegistration({ full_name: "magnus carlsen" }).normalizedName,
    );
    expect(projection.email).toBe("magnus@example.com");
    expect(projection.rating).toBe(2830);
    expect(projection.federation).toBe("NOR");
    expect(projection.phone).toBeNull();
    expect(projection.dob).toBeNull();
  });

  it("returns an empty name rather than throwing when full_name is absent", () => {
    expect(projectRegistration({}).fullName).toBe("");
  });
});

describe("buildReviewRows", () => {
  it("omits fields hidden by the engine's visibility rules", () => {
    const rows = buildReviewRows(fields, {
      full_name: "Judit Polgar",
      email: "judit@example.com",
      section: "open",
    });

    expect(rows.map((row) => row.key)).not.toContain("coach_name");
    expect(rows.find((row) => row.key === "section")?.display).toBe("Open");
  });

  it("includes conditionally revealed fields and renders blanks as an em dash", () => {
    const rows = buildReviewRows(fields, {
      full_name: "Judit Polgar",
      email: "judit@example.com",
      section: "u1600",
    });

    const coach = rows.find((row) => row.key === "coach_name");
    expect(coach).toBeDefined();
    expect(coach?.display).toBe("—");
    expect(coach?.answered).toBe(false);
  });
});

describe("hasRequiredSystemFields", () => {
  it("requires the reserved full_name column", () => {
    expect(hasRequiredSystemFields(fields)).toBe(true);
    expect(
      hasRequiredSystemFields(
        normalizeFields([{ key: "email", type: "email", label: "Email", required: true }]),
      ),
    ).toBe(false);
  });
});

describe("SlidingWindowRateLimiter", () => {
  it("allows up to the limit and then blocks within the window", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 2, windowMs: 1000 });
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 100).allowed).toBe(true);
    expect(limiter.check("a", 200).allowed).toBe(false);
  });

  it("scopes counters per key and forgets entries once the window elapses", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 1000 });
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("b", 0).allowed).toBe(true);
    expect(limiter.check("a", 500).allowed).toBe(false);
    expect(limiter.check("a", 1500).allowed).toBe(true);
  });
});
