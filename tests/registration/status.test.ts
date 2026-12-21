import { describe, expect, it } from "vitest";

import {
  ALL_TRANSITIONS,
  REGISTRATION_STATUSES,
  TERMINAL_STATUSES,
  allowedTargets,
  allowedTransitions,
  assertTransition,
  canTransition,
  evaluateTransition,
  illegalTargets,
  isRegistrationStatus,
  isTerminalStatus,
  transitionsForReason,
} from "@/lib/registration";

describe("registration status state machine", () => {
  it("covers the whole Phase 2.1 lifecycle", () => {
    expect([...REGISTRATION_STATUSES].sort()).toEqual(
      [
        "approved",
        "cancelled",
        "checked_in",
        "payment_pending",
        "pending",
        "rejected",
        "waitlisted",
        "withdrawn",
      ].sort(),
    );
    expect(isRegistrationStatus("pending")).toBe(true);
    expect(isRegistrationStatus("archived")).toBe(false);
    expect(isRegistrationStatus(7)).toBe(false);
  });

  it("allows the core Phase 2 transitions", () => {
    expect(canTransition("pending", "approved")).toBe(true);
    expect(canTransition("pending", "waitlisted")).toBe(true);
    expect(canTransition("pending", "rejected")).toBe(true);
    expect(canTransition("waitlisted", "approved")).toBe(true);
    expect(canTransition("approved", "withdrawn")).toBe(true);
    expect(canTransition("rejected", "pending")).toBe(true);
  });

  it("allows the reserved payment and check-in transitions without an enum change", () => {
    expect(canTransition("pending", "payment_pending")).toBe(true);
    expect(canTransition("payment_pending", "approved")).toBe(true);
    expect(canTransition("approved", "checked_in")).toBe(true);
    expect(canTransition("checked_in", "approved")).toBe(true);
    const reserved = ALL_TRANSITIONS.filter((transition) => transition.phase === "reserved");
    expect(reserved.length).toBeGreaterThan(0);
  });

  it("rejects illegal transitions with a reason", () => {
    const result = evaluateTransition("pending", "checked_in");
    expect(result.allowed).toBe(false);
    expect(result.transition).toBeNull();
    expect(result.message).toBe("Cannot move a registration from pending to checked_in");
  });

  it("rejects no-op, unknown and terminal sources", () => {
    expect(evaluateTransition("pending", "pending").message).toMatch(/already pending/);
    expect(evaluateTransition("nope", "pending").message).toMatch(/Unknown source status/);
    expect(evaluateTransition("pending", "nope").message).toMatch(/Unknown target status/);
    for (const terminal of TERMINAL_STATUSES) {
      expect(isTerminalStatus(terminal)).toBe(true);
      expect(allowedTransitions(terminal)).toHaveLength(0);
      expect(evaluateTransition(terminal, "pending").message).toMatch(/terminal status/);
    }
  });

  it("returns a reason code and message for allowed transitions", () => {
    const result = evaluateTransition("waitlisted", "approved");
    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("promote");
    expect(result.message).toBe("Promoted from the waiting list");
    expect(assertTransition("waitlisted", "approved").reason).toBe("promote");
    expect(() => assertTransition("checked_in", "pending")).toThrow(/Cannot move/);
  });

  it("partitions targets into allowed and illegal with no overlap", () => {
    for (const status of REGISTRATION_STATUSES) {
      const allowed = new Set(allowedTargets(status));
      const illegal = new Set(illegalTargets(status));
      expect(allowed.size + illegal.size).toBe(REGISTRATION_STATUSES.length);
      for (const target of allowed) expect(illegal.has(target)).toBe(false);
      expect(illegal.has(status)).toBe(true);
    }
  });

  it("declares no self transitions and no duplicate edges", () => {
    const seen = new Set<string>();
    for (const transition of ALL_TRANSITIONS) {
      expect(transition.from).not.toBe(transition.to);
      const edge = `${transition.from}->${transition.to}`;
      expect(seen.has(edge)).toBe(false);
      seen.add(edge);
      expect(transition.description.length).toBeGreaterThan(0);
    }
  });

  it("groups transitions by reason code for bulk actions", () => {
    expect(
      transitionsForReason("approve").every((transition) => transition.to === "approved"),
    ).toBe(true);
    expect(transitionsForReason("cancel").length).toBeGreaterThan(1);
    expect(transitionsForReason("promote")).toHaveLength(1);
  });

  it("is immutable and deterministic", () => {
    expect(Object.isFrozen(REGISTRATION_STATUSES)).toBe(true);
    expect(Object.isFrozen(ALL_TRANSITIONS)).toBe(true);
    expect(allowedTransitions("pending")).toBe(allowedTransitions("pending"));
    expect(evaluateTransition("pending", "approved")).toEqual(
      evaluateTransition("pending", "approved"),
    );
  });

  it("keeps every status reachable from pending except pending itself", () => {
    const seen = new Set(["pending"]);
    const queue = ["pending"];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const target of allowedTargets(current as never)) {
        if (!seen.has(target)) {
          seen.add(target);
          queue.push(target);
        }
      }
    }
    expect(seen.size).toBe(REGISTRATION_STATUSES.length);
  });
});
