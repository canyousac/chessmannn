import { describe, expect, it } from "vitest";

import { eventSubmitSchema } from "@/services/registration/publicEventRegistration.schema";

const TOURNAMENT_ID = "11111111-2222-4333-8444-555555555555";

describe("eventSubmitSchema — tournament selection shape", () => {
  it("accepts an empty selection for an event that has no tournaments yet", () => {
    const parsed = eventSubmitSchema.safeParse({
      slug: "summer-champion",
      tournamentIds: [],
      answers: { full_name: "Anaya R" },
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.tournamentIds).toEqual([]);
  });

  it("still accepts a real selection", () => {
    const parsed = eventSubmitSchema.safeParse({
      slug: "summer-champion",
      tournamentIds: [TOURNAMENT_ID],
      answers: {},
    });
    expect(parsed.success).toBe(true);
  });

  it("still rejects non-uuid ids and oversized selections", () => {
    expect(
      eventSubmitSchema.safeParse({ slug: "e", tournamentIds: ["nope"], answers: {} }).success,
    ).toBe(false);
    expect(
      eventSubmitSchema.safeParse({
        slug: "e",
        tournamentIds: Array.from({ length: 21 }, () => TOURNAMENT_ID),
        answers: {},
      }).success,
    ).toBe(false);
  });
});
