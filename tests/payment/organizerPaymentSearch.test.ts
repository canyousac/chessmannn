// Regression — organizer payment inbox search.
//
// Any search term used to blow up the payments list because the `or=` group
// mixed root (`utr`) and embedded (`registrations.*`) columns. These tests lock
// the two-step, organization-scoped search path.

import { describe, expect, it, vi } from "vitest";

import { normalizeVerificationQuery, resolveOrganizerInboxScope } from "@/lib/payment";
import { applyOrganizerInboxScope } from "@/services/payment/paymentInboxScope";
import {
  applyPaymentInboxSearch,
  paymentSearchConditions,
  registrationSearchConditions,
} from "@/services/payment/paymentInboxSearch";

interface Registration {
  id: string;
  tournament_id: string;
  registration_number: string | null;
  full_name: string;
  phone: string | null;
}

interface Payment {
  id: string;
  registration_id: string;
  status: string;
  method: string | null;
  utr: string | null;
}

const REGISTRATIONS: Registration[] = [
  {
    id: "11111111-1111-1111-1111-111111111111",
    tournament_id: "t1",
    registration_number: "BO-0006",
    full_name: "Danu Sekar",
    phone: "9876500006",
  },
  {
    id: "22222222-2222-2222-2222-222222222222",
    tournament_id: "t1",
    registration_number: "BO-0007",
    full_name: "Ravi Kumar",
    phone: null,
  },
  {
    id: "33333333-3333-3333-3333-333333333333",
    tournament_id: "other",
    registration_number: "BO-0006",
    full_name: "Danu Other",
    phone: "9000000000",
  },
];

const PAYMENTS: Payment[] = [
  {
    id: "p1",
    registration_id: "11111111-1111-1111-1111-111111111111",
    status: "approved",
    method: "gateway",
    utr: null,
  },
  {
    id: "p2",
    registration_id: "22222222-2222-2222-2222-222222222222",
    status: "pending_verification",
    method: "upi_manual",
    utr: "UTR12345",
  },
  {
    id: "p3",
    registration_id: "33333333-3333-3333-3333-333333333333",
    status: "approved",
    method: "gateway",
    utr: null,
  },
];

function likeToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

/** Minimal PostgREST-shaped fake: only what the search path uses. */
function makeSupabase() {
  const orGroups: string[] = [];
  const client = {
    from(table: string) {
      const state = { eq: {} as Record<string, string>, or: [] as string[] };
      const builder = {
        state,
        select() {
          return builder;
        },
        eq(column: string, value: string) {
          state.eq[column] = value;
          return builder;
        },
        in() {
          return builder;
        },
        is() {
          return builder;
        },
        or(group: string) {
          state.or.push(group);
          orGroups.push(group);
          return builder;
        },
        limit() {
          if (table !== "registrations") throw new Error("unexpected limit");
          const group = state.or[0] ?? "";
          const patterns = group
            .split(",")
            .map((condition) => condition.split(".ilike.")[1] ?? "")
            .map(likeToRegExp);
          const rows = REGISTRATIONS.filter(
            (row) => row.tournament_id === state.eq["tournament_id"],
          )
            .filter((row) =>
              patterns.some(
                (re) =>
                  re.test(row.registration_number ?? "") ||
                  re.test(row.full_name) ||
                  re.test(row.phone ?? ""),
              ),
            )
            .map((row) => ({ id: row.id }));
          return Promise.resolve({ data: rows, error: null });
        },
      };
      return builder;
    },
    orGroups,
  };
  return client as unknown as Parameters<typeof applyPaymentInboxSearch>[0] & {
    orGroups: string[];
  };
}

/** Resolves the payment rows a search group would return. */
function resolvePayments(
  group: string,
  statuses: readonly string[] | null,
  methodScope: string,
): Payment[] {
  const utrCondition = group.split(",").find((part) => part.startsWith("utr.ilike."));
  const utrPattern = utrCondition ? likeToRegExp(utrCondition.slice("utr.ilike.".length)) : null;
  const ids = (group.match(/registration_id\.in\.\(([^)]*)\)/)?.[1] ?? "")
    .split(",")
    .filter(Boolean);
  return PAYMENTS.filter((payment) => {
    if (statuses !== null && !statuses.includes(payment.status)) return false;
    const isGateway = payment.method === "gateway";
    if (methodScope === "gateway" && !isGateway) return false;
    if (methodScope === "manual" && isGateway) return false;
    if (methodScope === "none") return false;
    const byUtr = utrPattern !== null && payment.utr !== null && utrPattern.test(payment.utr);
    return byUtr || ids.includes(payment.registration_id);
  });
}

async function search(term: string, view = "all" as const, method = "all" as const) {
  const supabase = makeSupabase();
  const query = normalizeVerificationQuery({ q: term });
  const scope = resolveOrganizerInboxScope(view, method);
  const base = applyOrganizerInboxScope(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase as any).from("registration_payments").select("*").eq("tournament_id", "t1"),
    scope,
  );
  const { builder } = await applyPaymentInboxSearch(supabase, base, "t1", query.q);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const groups = (builder as any).state.or as string[];
  const searchGroup = groups.find((group) => group.includes("registration_id.in.")) ?? "";
  return {
    searchGroup,
    groups,
    rows:
      searchGroup === ""
        ? PAYMENTS
        : resolvePayments(searchGroup, scope.statuses, scope.methodScope),
  };
}

describe("payment search filter shape", () => {
  it("never mixes embedded columns into the payment or-group", async () => {
    const { groups } = await search("danu");
    for (const group of groups) expect(group).not.toContain("registrations.");
  });

  it("searches registration number, name and phone on the registrations table", () => {
    const conditions = registrationSearchConditions("%danu%");
    expect(conditions).toContain("registration_number.ilike.%danu%");
    expect(conditions).toContain("full_name.ilike.%danu%");
    expect(conditions).toContain("phone.ilike.%danu%");
  });

  it("keeps an impossible id when nothing matched, so no rows leak", () => {
    const group = paymentSearchConditions("%zzz%", []);
    expect(group).toContain("registration_id.in.(00000000-0000-0000-0000-000000000000)");
  });
});

describe("payment search results", () => {
  it("finds BO-0006 from a partial numeric term", async () => {
    const { rows } = await search("006");
    expect(rows.map((row) => row.id)).toEqual(["p1"]);
  });

  it("finds the player by name", async () => {
    const { rows } = await search("danu");
    expect(rows.map((row) => row.id)).toEqual(["p1"]);
  });

  it("is case-insensitive for names", async () => {
    const upper = await search("DANU");
    expect(upper.rows.map((row) => row.id)).toEqual(["p1"]);
  });

  it("matches partial names", async () => {
    const { rows } = await search("seka");
    expect(rows.map((row) => row.id)).toEqual(["p1"]);
  });

  it("finds a payment by phone", async () => {
    const { rows } = await search("98765");
    expect(rows.map((row) => row.id)).toEqual(["p1"]);
  });

  it("finds a payment by UTR", async () => {
    const { rows } = await search("utr123");
    expect(rows.map((row) => row.id)).toEqual(["p2"]);
  });

  it("returns an empty list (not an error) when nothing matches", async () => {
    const { rows } = await search("zzzz-nothing");
    expect(rows).toEqual([]);
  });

  it("handles special characters safely", async () => {
    const { searchGroup } = await search("%_,()danu");
    expect(searchGroup).toContain("utr.ilike.%danu%");
    expect(searchGroup).not.toContain("(%");
  });

  it("leaves the query untouched for empty and whitespace terms", async () => {
    for (const term of ["", "   "]) {
      const { searchGroup, rows } = await search(term);
      expect(searchGroup).toBe("");
      expect(rows).toEqual(PAYMENTS);
    }
  });

  it("stays scoped to the tournament (other tournaments never match)", async () => {
    const { rows } = await search("danu");
    expect(rows.map((row) => row.id)).not.toContain("p3");
  });
});

describe("payment search works with every filter view", () => {
  it("works with the Paid filter", async () => {
    const { rows } = await search("danu", "paid");
    expect(rows.map((row) => row.id)).toEqual(["p1"]);
  });

  it("works with the Failed filter", async () => {
    const { rows } = await search("danu", "failed");
    expect(rows).toEqual([]);
  });

  it("works with the Awaiting payment filter", async () => {
    const { rows } = await search("ravi", "awaiting_payment");
    expect(rows).toEqual([]);
  });

  it("works with the Manual verification filter", async () => {
    const { rows } = await search("ravi", "manual_verification");
    expect(rows.map((row) => row.id)).toEqual(["p2"]);
  });
});

describe("no extra queries for an empty search", () => {
  it("does not query registrations when the term is empty", async () => {
    const supabase = makeSupabase();
    const spy = vi.spyOn(supabase, "from");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const base = (supabase as any).from("registration_payments").select("*");
    spy.mockClear();
    await applyPaymentInboxSearch(supabase, base, "t1", "  ");
    expect(spy).not.toHaveBeenCalled();
  });
});
