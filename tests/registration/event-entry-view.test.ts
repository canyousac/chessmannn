import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { eventEntryRows, resolveEntryPaymentId } from "@/lib/registration/eventEntryView";
import { planEntrySync } from "@/lib/registration/entrySync";

const F = "event-form";
const parent = {
  id: "P",
  form_id: F,
  parent_registration_id: null,
  tournament_name: null,
  name: "magnus",
};
const child = (id: string, t: string) => ({
  id,
  form_id: `tf-${id}`,
  parent_registration_id: "P",
  tournament_name: t,
  name: "magnus",
});
const read = (p: string) => readFileSync(p, "utf8");

describe("organizer entries view", () => {
  it("hides the parent and shows one row for one entry with its tournament", () => {
    const rows = eventEntryRows([parent, child("C1", "BlitZing Open")], F);
    expect(rows.map((r) => r.id)).toEqual(["C1"]);
    expect(rows[0]!.tournament_name).toBe("BlitZing Open");
    expect(rows[0]!.parent?.id).toBe("P");
  });

  it("shows one row per selected tournament and no parent row", () => {
    const rows = eventEntryRows(
      [
        parent,
        child("C1", "BlitZing Open"),
        child("C2", "Rapid Open"),
        child("C3", "Classical Open"),
      ],
      F,
    );
    expect(rows.map((r) => r.tournament_name)).toEqual([
      "BlitZing Open",
      "Rapid Open",
      "Classical Open",
    ]);
    expect(rows.some((r) => r.id === "P")).toBe(false);
  });

  it("keeps a parent with no entries visible and does not mutate input", () => {
    const input = [parent];
    expect(eventEntryRows(input, F).map((r) => r.id)).toEqual(["P"]);
    expect(input).toHaveLength(1);
  });

  it("ignores other forms", () => {
    expect(eventEntryRows([parent, child("C1", "X")], "other")).toEqual([]);
  });
});

describe("entry payment resolution", () => {
  it("uses the parent's payment for an entry without one", () => {
    expect(resolveEntryPaymentId(null, { payment_id: "payu-parent" })).toBe("payu-parent");
  });
  it("prefers an entry's own payment (standalone / manual UPI unchanged)", () => {
    expect(resolveEntryPaymentId("own", { payment_id: "parent" })).toBe("own");
    expect(resolveEntryPaymentId("manual", null)).toBe("manual");
    expect(resolveEntryPaymentId(null, null)).toBeNull();
  });

  it("review workspace refunds the resolved (parent) payment through the shared refund section", () => {
    const src = read("src/components/registration/review/RegistrationReviewWorkspace.tsx");
    expect(src).toMatch(/resolveEntryPaymentId\(/);
    expect(src).toMatch(/PaymentRefundSection[\s\S]*paymentId=\{payment\.payment\.id\}/);
    expect(src).toMatch(/provider=\{payment\.payment\.provider\}/);
  });

  it("detail read loads the parent read-only; no writes to payments or registrations", () => {
    const src = read("src/services/registration/registrationInbox.functions.ts");
    const fn = src.slice(
      src.indexOf("async function loadEntryParent"),
      src.indexOf("function paymentFactsOf"),
    );
    expect(fn).toMatch(/\.select\(ROW_COLUMNS\)/);
    expect(fn).not.toMatch(/\.(insert|update|delete|upsert)\(/);
  });
});

describe("approval sync unchanged", () => {
  it("stays idempotent", () => {
    const p = {
      id: "P",
      status: "approved" as const,
      tournamentId: null,
      parentRegistrationId: null,
      deletedAt: null,
    };
    expect(planEntrySync("approved", p, [])).toEqual([]);
  });
});
