// Regression: organizer_request_refund combined aggregates with FOR UPDATE,
// which Postgres rejects (0A000), so every refund failed before reaching the
// provider. The fix migration must lock and aggregate in separate statements.

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const FIX = readFileSync("db/migrations/20260940000000_fix_refund_reservation_lock.sql", "utf8")
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

const statements = FIX.split(";").map((s) => s.replace(/\s+/g, " ").toLowerCase());

describe("refund reservation lock fix", () => {
  it("redefines organizer_request_refund with the same signature and grants", () => {
    expect(FIX).toMatch(/create or replace function public\.organizer_request_refund\(/);
    expect(FIX).toMatch(
      /grant execute on function public\.organizer_request_refund\(uuid, numeric, text, text, text, text\)\s+to authenticated, service_role/,
    );
  });

  it("never combines an aggregate with a row lock", () => {
    for (const s of statements) {
      if (/\bfor update\b/.test(s)) {
        expect(s).not.toMatch(/\b(sum|max|min|count|avg)\s*\(/);
      }
    }
  });

  it("still locks the sibling refund rows and the payment row", () => {
    expect(
      statements.some((s) =>
        /perform 1 from public\.registration_payment_refunds where payment_id = _payment_id for update/.test(
          s,
        ),
      ),
    ).toBe(true);
    expect(
      statements.some((s) =>
        /from public\.registration_payments where id = _payment_id for update/.test(s),
      ),
    ).toBe(true);
  });

  it("keeps the in-flight guard so a processing refund is never re-issued", () => {
    expect(FIX).toContain("REFUND_ALREADY_PROCESSING");
    expect(FIX).toContain("REFUND_AMOUNT_EXCEEDS_REMAINING");
  });
});
