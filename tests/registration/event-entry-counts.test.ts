import { describe, expect, it } from "vitest";
import {
  eventEntryCounts,
  eventEntryRows,
  resolveEntryPaymentId,
} from "@/lib/registration/eventEntryView";

const F = "form-1";
const row = (id: string, status: string, parent: string | null = null) => ({
  id,
  form_id: F,
  parent_registration_id: parent,
  tournament_name: parent ? `T-${id}` : null,
  status,
});

describe("Entries counts follow displayed tournament entries", () => {
  it("one event registration + one entry → Entries 1", () => {
    const rows = [row("p", "approved"), row("c1", "approved", "p")];
    expect(eventEntryCounts(rows, F)).toEqual({ total: 1, pending: 0 });
  });

  it("one event registration + three entries → Entries 3", () => {
    const rows = [
      row("p", "approved"),
      row("c1", "approved", "p"),
      row("c2", "approved", "p"),
      row("c3", "approved", "p"),
    ];
    expect(eventEntryCounts(rows, F).total).toBe(3);
  });

  it("five event entries from five parent signups display five players, not ten", () => {
    const rows = Array.from({ length: 5 }, (_, index) => [
      row(`parent-${index}`, "approved"),
      row(`entry-${index}`, "approved", `parent-${index}`),
    ]).flat();
    expect(eventEntryRows(rows, F)).toHaveLength(5);
    expect(eventEntryCounts(rows, F).total).toBe(5);
  });

  it("never counts the parent as a displayed entry", () => {
    const rows = [row("p", "pending"), row("c1", "approved", "p")];
    const view = eventEntryRows(rows, F);
    expect(view.map((r) => r.id)).toEqual(["c1"]);
    expect(eventEntryCounts(rows, F)).toEqual({ total: 1, pending: 0 });
  });

  it("awaiting-review count matches displayed entries", () => {
    const rows = [
      row("p", "approved"),
      row("c1", "pending", "p"),
      row("c2", "payment_pending", "p"),
      row("c3", "approved", "p"),
    ];
    const view = eventEntryRows(rows, F);
    const counts = eventEntryCounts(rows, F);
    expect(counts.total).toBe(view.length);
    expect(counts.pending).toBe(
      view.filter((r) => r.status === "pending" || r.status === "payment_pending").length,
    );
    expect(counts.pending).toBe(2);
  });

  it("refund/payment still resolves to the event registration's payment", () => {
    expect(resolveEntryPaymentId(null, { payment_id: "pay-parent" })).toBe("pay-parent");
    expect(resolveEntryPaymentId("pay-own", { payment_id: "pay-parent" })).toBe("pay-own");
    expect(resolveEntryPaymentId(null, null)).toBeNull();
  });
});
