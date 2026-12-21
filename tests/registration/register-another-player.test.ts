import { describe, expect, it } from "vitest";
import { registerAnotherPlayerPath, resumePaymentPath } from "@/lib/registration/public-link";
import { publicAttendeesQueryOptions } from "@/services/registration/publicAttendees.queries";

describe("register another player", () => {
  it("opens a fresh player on the same form", () => {
    expect(registerAnotherPlayerPath("/register/form-token")).toBe("/register/form-token?new=1");
    expect(registerAnotherPlayerPath("/register/event/spring-open")).toBe(
      "/register/event/spring-open?new=1",
    );
  });
  it("removes old registration and payment markers", () => {
    expect(registerAnotherPlayerPath("/register/form-token?r=old-player&step=payment#pass")).toBe(
      "/register/form-token?new=1",
    );
  });
  it("does not change payment resumption", () => {
    expect(resumePaymentPath("/register/form-token", "old-player")).toBe(
      "/register/form-token?r=old-player&step=payment",
    );
  });
  it("rejects external or unrelated destinations", () => {
    expect(registerAnotherPlayerPath("https://example.com/register/form-token")).toBeNull();
    expect(registerAnotherPlayerPath("/status/player-token")).toBeNull();
    expect(registerAnotherPlayerPath(null)).toBeNull();
  });
  it("refreshes attendee counts on return and waits for the form token", () => {
    expect(publicAttendeesQueryOptions("form-token").staleTime).toBe(0);
    expect(publicAttendeesQueryOptions("").enabled).toBe(false);
  });
});
