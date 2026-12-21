import { describe, expect, it } from "vitest";
import { transactionContextIds, transactionContextName } from "@/lib/payment/transaction-context";

describe("transaction context", () => {
  it("resolves an event-level payment through its registration form", () => {
    expect(
      transactionContextIds(null, {
        tournament_id: null,
        event_id: null,
        registration_forms: { tournament_id: null, event_id: "event" },
      }),
    ).toEqual({ tournamentId: null, eventId: "event" });
    expect(transactionContextName("Summer Series", null)).toBe("Summer Series");
  });
  it("recovers standalone tournament context when payment scope is absent", () => {
    expect(
      transactionContextIds(null, {
        tournament_id: "standalone",
        event_id: null,
        registration_forms: null,
      }).tournamentId,
    ).toBe("standalone");
    expect(transactionContextName(null, "Blitz Masters")).toBe("Blitz Masters");
  });
  it("shows both event and section names while keeping payment scope authoritative", () => {
    expect(
      transactionContextIds("section", {
        tournament_id: "other",
        event_id: "event",
        registration_forms: null,
      }),
    ).toEqual({ tournamentId: "section", eventId: "event" });
    expect(transactionContextName("Summer Series", "Under 12")).toBe("Summer Series · Under 12");
  });
});
