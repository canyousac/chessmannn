import { describe, expect, it } from "vitest";
import { feedbackEligibilityReason, isFeedbackEligible } from "@/lib/feedback/eligibility";

describe("isFeedbackEligible", () => {
  it("opens a published form for a finished tournament", () => {
    expect(isFeedbackEligible({ formStatus: "published", tournamentStatus: "finished" })).toBe(
      true,
    );
  });

  it("keeps a published form closed while the tournament is running", () => {
    expect(isFeedbackEligible({ formStatus: "published", tournamentStatus: "running" })).toBe(
      false,
    );
  });

  it("never opens manually closed forms, even for finished targets", () => {
    expect(isFeedbackEligible({ formStatus: "closed", tournamentStatus: "finished" })).toBe(false);
  });

  it("opens for a completed event when every attached tournament is finished", () => {
    expect(
      isFeedbackEligible({
        formStatus: "published",
        eventStatus: "completed",
        eventTournamentStatuses: ["finished", "archived"],
      }),
    ).toBe(true);
  });

  it("stays closed when any attached tournament is unfinished", () => {
    expect(
      isFeedbackEligible({
        formStatus: "published",
        eventStatus: "completed",
        eventTournamentStatuses: ["finished", "running"],
      }),
    ).toBe(false);
  });

  it("opens for a still-published event once every tournament is finished", () => {
    expect(
      isFeedbackEligible({
        formStatus: "published",
        eventStatus: "published",
        eventTournamentStatuses: ["finished", "finished"],
      }),
    ).toBe(true);
  });

  it("decides an event with no tournaments by its own status", () => {
    expect(
      isFeedbackEligible({
        formStatus: "published",
        eventStatus: "completed",
        eventTournamentStatuses: [],
      }),
    ).toBe(true);
    expect(
      isFeedbackEligible({
        formStatus: "published",
        eventStatus: "published",
        eventTournamentStatuses: [],
      }),
    ).toBe(false);
  });
});

describe("feedbackEligibilityReason", () => {
  it("explains unfinished tournaments on a completed event", () => {
    expect(
      feedbackEligibilityReason({
        formStatus: "published",
        eventStatus: "completed",
        eventTournamentStatuses: ["running"],
      }),
    ).toBe("All tournaments in the event must finish before feedback opens.");
  });

  it("returns null when the form is open", () => {
    expect(
      feedbackEligibilityReason({ formStatus: "published", tournamentStatus: "finished" }),
    ).toBeNull();
  });
});
