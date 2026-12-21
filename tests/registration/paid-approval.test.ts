// Phase 4.2 — paid registration single approval.
//
// Engine-level guards for the workflow simplification: the organizer inbox
// must name the stage a paid registrant is actually waiting in, and it must do
// so without inventing statuses outside the registration status machine.

import { describe, expect, it } from "vitest";

import { registrationStageLabel, TAB_STATUSES } from "@/lib/registration/inbox";
import { REGISTRATION_STATUSES } from "@/lib/registration/status";

describe("registrationStageLabel", () => {
  it("shows payment pending before proof arrives", () => {
    expect(registrationStageLabel("payment_pending", null)).toBe("Payment pending");
    expect(registrationStageLabel("payment_pending", "submitted")).toBe("Payment pending");
  });

  it("shows awaiting verification once proof is submitted", () => {
    expect(registrationStageLabel("payment_pending", "pending_verification")).toBe(
      "Awaiting payment verification",
    );
  });

  it("surfaces a rejected payment", () => {
    expect(registrationStageLabel("payment_pending", "rejected")).toBe("Payment rejected");
  });

  it("falls back to the registration status elsewhere", () => {
    expect(registrationStageLabel("approved", "approved")).toBe("Approved");
    expect(registrationStageLabel("waitlisted", null)).toBe("Waitlisted");
  });

  it("never invents a status outside the machine", () => {
    for (const status of REGISTRATION_STATUSES) {
      expect(registrationStageLabel(status, null).length).toBeGreaterThan(0);
    }
  });

  it("keeps paid registrations in the inbox tab", () => {
    expect(TAB_STATUSES.inbox).toContain("payment_pending");
  });
});
