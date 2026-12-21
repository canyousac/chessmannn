import { describe, expect, it } from "vitest";
import {
  canCreateAcademy,
  ONBOARDING_PERSONAS,
  finishDestination,
  intentFor,
  shouldShowFirstRun,
  stepsFor,
} from "@/lib/onboarding/first-run";

describe("first-run onboarding rules", () => {
  it("shows the flow to a brand-new account", () => {
    expect(shouldShowFirstRun({ firstRunCompleted: false, workspaceTourSeen: false })).toBe(true);
  });

  it("skips users who completed it", () => {
    expect(shouldShowFirstRun({ firstRunCompleted: true, workspaceTourSeen: false })).toBe(false);
  });

  it("skips existing users who already used the workspace (new device, OAuth or password)", () => {
    expect(shouldShowFirstRun({ firstRunCompleted: false, workspaceTourSeen: true })).toBe(false);
  });

  it("replays for an existing user who restarted it from Help & Support", () => {
    expect(
      shouldShowFirstRun({
        firstRunCompleted: false,
        workspaceTourSeen: true,
        replayRequested: true,
      }),
    ).toBe(true);
  });

  it("stops replaying once the replay is completed", () => {
    expect(
      shouldShowFirstRun({
        firstRunCompleted: true,
        workspaceTourSeen: true,
        replayRequested: true,
      }),
    ).toBe(false);
  });

  it("offers only Academy Owner and Tournament Organizer to new users", () => {
    expect(ONBOARDING_PERSONAS).toEqual(["academy_owner", "organizer"]);
  });

  it("has no generic setup page; each role gets its own setup step", () => {
    expect(stepsFor("academy_owner")).toEqual(["appearance", "persona", "owner_setup", "finish"]);
    expect(stepsFor("organizer")).toEqual(["appearance", "persona", "organizer_setup", "finish"]);
  });

  it("only the server-confirmed workspace owner sets up (names) an academy", () => {
    expect(intentFor("academy_owner", "owner")).toBe("create_academy");
    for (const role of ["admin", "member", "orbiter", null] as const) {
      expect(canCreateAcademy(role)).toBe(false);
      expect(intentFor("academy_owner", role)).toBe("join_academy");
    }
  });

  it("organizers never get the academy setup, even as workspace owner", () => {
    expect(intentFor("organizer", "owner")).toBe("workspace");
    expect(stepsFor("organizer")).not.toContain("owner_setup");
  });

  it("sends organizers to tournaments and academy owners to the dashboard", () => {
    expect(finishDestination(intentFor("organizer", "owner"))).toBe("/workspace/tournaments");
    expect(finishDestination(intentFor("academy_owner", "owner"))).toBe("/dashboard");
  });
});
