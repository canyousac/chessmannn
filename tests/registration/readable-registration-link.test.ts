import { describe, expect, it } from "vitest";

import {
  registerAnotherPlayerPath,
  shareableRegistrationPath,
  tournamentRegistrationPath,
} from "@/lib/registration/public-link";

describe("readable registration links", () => {
  it("names a standalone tournament form after the tournament", () => {
    expect(tournamentRegistrationPath("city-open-2026")).toBe("/t/city-open-2026/register");
    expect(
      shareableRegistrationPath({
        token: "abc123def456",
        targetType: "tournament",
        targetSlug: "city-open-2026",
      }),
    ).toBe("/t/city-open-2026/register");
  });

  it("names an event form after the event", () => {
    expect(
      shareableRegistrationPath({ token: "abc123def456", targetType: "event", targetSlug: "fest" }),
    ).toBe("/register/event/fest");
  });

  it("falls back to the token link when no slug is known", () => {
    expect(
      shareableRegistrationPath({
        token: "abc123def456",
        targetType: "tournament",
        targetSlug: "",
      }),
    ).toBe("/register/abc123def456");
  });

  it("lets a player register another player from the readable link", () => {
    expect(registerAnotherPlayerPath("/t/city-open-2026/register")).toBe(
      "/t/city-open-2026/register?new=1",
    );
  });
});
