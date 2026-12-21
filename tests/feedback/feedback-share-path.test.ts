import { describe, expect, it } from "vitest";
import { publicFeedbackPath } from "@/lib/registration/public-link";

describe("publicFeedbackPath", () => {
  it("names event feedback links after the event", () => {
    expect(publicFeedbackPath("event", "spring-open-2026")).toBe(
      "/event/spring-open-2026/feedback",
    );
  });

  it("names standalone tournament feedback links after the tournament", () => {
    expect(publicFeedbackPath("tournament", "city-blitz")).toBe("/t/city-blitz/feedback");
  });
});
