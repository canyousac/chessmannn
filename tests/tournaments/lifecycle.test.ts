import { describe, expect, it } from "vitest";
import {
  deriveTournamentLifecycleStatus,
  nextTournamentLifecycleStatus,
  type TournamentLifecycleFacts,
} from "@/lib/tournaments/lifecycle";

const base: TournamentLifecycleFacts = {
  storedStatus: "draft",
  numRounds: 5,
  roundsStarted: 0,
  roundsCompleted: 0,
};

describe("deriveTournamentLifecycleStatus", () => {
  it("stays draft with no rounds and no published form", () => {
    expect(deriveTournamentLifecycleStatus(base)).toBe("draft");
  });

  it("is registration when a form is published and no round exists", () => {
    expect(deriveTournamentLifecycleStatus({ ...base, hasPublishedRegistrationForm: true })).toBe(
      "registration",
    );
  });

  it("is running once a round is under way", () => {
    expect(deriveTournamentLifecycleStatus({ ...base, roundsStarted: 1 })).toBe("running");
  });

  it("is finished when every planned round is completed", () => {
    expect(deriveTournamentLifecycleStatus({ ...base, roundsStarted: 5, roundsCompleted: 5 })).toBe(
      "finished",
    );
  });

  it("stays running while a required playoff is undecided", () => {
    expect(
      deriveTournamentLifecycleStatus({
        ...base,
        roundsStarted: 5,
        roundsCompleted: 5,
        playoffPending: true,
      }),
    ).toBe("running");
  });
});

describe("nextTournamentLifecycleStatus — backward compatibility", () => {
  it("leaves an existing draft alone", () => {
    expect(nextTournamentLifecycleStatus(base)).toBeNull();
  });

  it("never touches an archived tournament", () => {
    expect(
      nextTournamentLifecycleStatus({
        ...base,
        storedStatus: "archived",
        roundsStarted: 5,
        roundsCompleted: 5,
      }),
    ).toBeNull();
  });

  it("keeps a finished tournament finished when a form is published", () => {
    expect(
      nextTournamentLifecycleStatus({
        ...base,
        storedStatus: "finished",
        hasPublishedRegistrationForm: true,
      }),
    ).toBeNull();
  });

  it("keeps a running tournament running when a form is published", () => {
    expect(
      nextTournamentLifecycleStatus({
        ...base,
        storedStatus: "running",
        roundsStarted: 1,
        hasPublishedRegistrationForm: true,
      }),
    ).toBeNull();
  });

  it("does not drop a registration tournament back to draft when its form closes", () => {
    expect(
      nextTournamentLifecycleStatus({
        ...base,
        storedStatus: "registration",
        hasPublishedRegistrationForm: false,
      }),
    ).toBeNull();
  });

  it("moves a pre-round draft into registration when its form is published", () => {
    expect(nextTournamentLifecycleStatus({ ...base, hasPublishedRegistrationForm: true })).toBe(
      "registration",
    );
  });

  it("walks a draft all the way to running when a round starts", () => {
    expect(nextTournamentLifecycleStatus({ ...base, roundsStarted: 1 })).toBe("running");
  });

  it("finishes a running tournament after the last round", () => {
    expect(
      nextTournamentLifecycleStatus({
        ...base,
        storedStatus: "running",
        roundsStarted: 5,
        roundsCompleted: 5,
      }),
    ).toBe("finished");
  });

  it("ignores an unknown stored status", () => {
    expect(
      nextTournamentLifecycleStatus({ ...base, storedStatus: "legacy_state", roundsStarted: 1 }),
    ).toBeNull();
  });
});
