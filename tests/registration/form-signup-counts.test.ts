import { describe, expect, it } from "vitest";
import { formSignupCounts } from "@/lib/registration/eventEntryView";

const row = (id: string, form: string, status: string, parent: string | null = null) => ({
  id,
  form_id: form,
  parent_registration_id: parent,
  status,
});

describe("Registrations list sign-up counts", () => {
  it("event form: one submission with one tournament → 1 sign-up (not 2)", () => {
    const c = formSignupCounts([row("p", "E", "approved"), row("c1", "E", "approved", "p")]);
    expect(c.get("E")).toEqual({ total: 1, pending: 0 });
  });

  it("event form: one submission selecting multiple tournaments → 1 sign-up", () => {
    const rows = [
      row("p", "E", "pending"),
      row("c1", "E", "pending", "p"),
      row("c2", "E", "pending", "p"),
      row("c3", "E", "approved", "p"),
    ];
    expect(formSignupCounts(rows).get("E")).toEqual({ total: 1, pending: 1 });
  });

  it("multiple submissions count once each", () => {
    const rows = [
      row("p1", "E", "approved"),
      row("a", "E", "approved", "p1"),
      row("b", "E", "approved", "p1"),
      row("p2", "E", "approved"),
      row("c", "E", "approved", "p2"),
    ];
    expect(formSignupCounts(rows).get("E")?.total).toBe(2);
  });

  it("tournament form rows count one per submission", () => {
    const rows = [row("r1", "T", "approved"), row("r2", "T", "payment_pending")];
    expect(formSignupCounts(rows).get("T")).toEqual({ total: 2, pending: 1 });
  });

  it("zero submissions → no entry (shown as 0)", () => {
    expect(formSignupCounts([]).get("E")?.total ?? 0).toBe(0);
  });

  it("legacy parent with no entries still counts once", () => {
    expect(formSignupCounts([row("p", "E", "pending")]).get("E")).toEqual({ total: 1, pending: 1 });
  });
});

describe("sign-up counts — full matrix", () => {
  const total = (rows: ReturnType<typeof row>[], f: string) =>
    formSignupCounts(rows).get(f)?.total ?? 0;
  const event = (n: number, people: number) =>
    Array.from({ length: people }).flatMap((_, p) => [
      row(`p${p}`, "E", "pending"),
      ...Array.from({ length: n }).map((_, i) => row(`p${p}c${i}`, "E", "pending", `p${p}`)),
    ]);

  it("standalone: 0 / 1 / 4 submissions", () => {
    expect(total([], "T")).toBe(0);
    expect(total([row("a", "T", "approved")], "T")).toBe(1);
    expect(
      total(
        ["a", "b", "c", "d"].map((id) => row(id, "T", "rejected")),
        "T",
      ),
    ).toBe(4);
  });

  it("event: 0 and one person selecting 1, 2, 3 tournaments → 1", () => {
    expect(total([], "E")).toBe(0);
    for (const n of [1, 2, 3]) expect(total(event(n, 1), "E")).toBe(1);
  });

  it("event: 3 people with different selections → 3, needs review not multiplied", () => {
    const rows = [
      row("a", "E", "pending"),
      row("a1", "E", "pending", "a"),
      row("b", "E", "pending"),
      row("b1", "E", "pending", "b"),
      row("b2", "E", "pending", "b"),
      row("c", "E", "approved"),
      ...["1", "2", "3"].map((i) => row(`c${i}`, "E", "approved", "c")),
    ];
    expect(formSignupCounts(rows).get("E")).toEqual({ total: 3, pending: 2 });
    expect(formSignupCounts(event(5, 1)).get("E")).toEqual({ total: 1, pending: 1 });
  });
});
