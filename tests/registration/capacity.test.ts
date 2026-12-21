import { describe, expect, it } from "vitest";

import {
  promotableSeats,
  resolveCapacity,
  resolveWaitlist,
  waitlistPosition,
} from "@/lib/registration";

describe("capacity resolver", () => {
  it("accepts while seats remain, counting pending plus approved", () => {
    const result = resolveCapacity({ capacity: 10, approved: 4, pending: 3 });
    expect(result.consumed).toBe(7);
    expect(result.availableSeats).toBe(3);
    expect(result.remainingCapacity).toBe(3);
    expect(result.decision).toBe("accept");
    expect(result.isFull).toBe(false);
    expect(result.reason).toBe("3 of 10 seats available");
  });

  it("waitlists once pending plus approved fills capacity", () => {
    const result = resolveCapacity({ capacity: 10, approved: 4, pending: 6, waitlisted: 2 });
    expect(result.availableSeats).toBe(0);
    expect(result.isFull).toBe(true);
    expect(result.decision).toBe("waitlist");
    expect(result.reason).toMatch(/position 3/);
  });

  it("rejects when the waiting list is disabled", () => {
    const result = resolveCapacity({
      capacity: 2,
      approved: 2,
      pending: 0,
      waitlistEnabled: false,
    });
    expect(result.decision).toBe("reject");
    expect(result.reason).toMatch(/waiting list is disabled/);
  });

  it("rejects when the waiting list itself is full", () => {
    const result = resolveCapacity({
      capacity: 2,
      approved: 2,
      pending: 0,
      waitlisted: 5,
      waitlistCapacity: 5,
    });
    expect(result.decision).toBe("reject");
    expect(result.reason).toMatch(/both full/);
    expect(
      resolveCapacity({ capacity: 2, approved: 2, pending: 0, waitlisted: 4, waitlistCapacity: 5 })
        .decision,
    ).toBe("waitlist");
  });

  it("treats null capacity as unlimited", () => {
    const result = resolveCapacity({ capacity: null, approved: 500, pending: 20, waitlisted: 3 });
    expect(result.isUnlimited).toBe(true);
    expect(result.remainingCapacity).toBeNull();
    expect(result.availableSeats).toBe(Number.POSITIVE_INFINITY);
    expect(result.decision).toBe("accept");
    expect(promotableSeats(result)).toBe(3);
  });

  it("handles zero capacity and oversold events", () => {
    expect(resolveCapacity({ capacity: 0, approved: 0, pending: 0 }).decision).toBe("waitlist");
    const oversold = resolveCapacity({ capacity: 5, approved: 7, pending: 0 });
    expect(oversold.remainingCapacity).toBe(-2);
    expect(oversold.availableSeats).toBe(0);
    expect(oversold.decision).toBe("waitlist");
  });

  it("caps promotions at both available seats and waitlist length", () => {
    expect(
      promotableSeats(resolveCapacity({ capacity: 10, approved: 8, pending: 0, waitlisted: 5 })),
    ).toBe(2);
    expect(
      promotableSeats(resolveCapacity({ capacity: 10, approved: 8, pending: 0, waitlisted: 1 })),
    ).toBe(1);
    expect(
      promotableSeats(resolveCapacity({ capacity: 10, approved: 10, pending: 0, waitlisted: 4 })),
    ).toBe(0);
  });

  it("rejects invalid counts", () => {
    expect(() => resolveCapacity({ capacity: 5, approved: -1, pending: 0 })).toThrow(RangeError);
    expect(() => resolveCapacity({ capacity: 5, approved: 1.5, pending: 0 })).toThrow(
      /non-negative integer/,
    );
    expect(() => resolveCapacity({ capacity: -5, approved: 0, pending: 0 })).toThrow(/capacity/);
    expect(() =>
      resolveCapacity({ capacity: 5, approved: 0, pending: 0, waitlistCapacity: -1 }),
    ).toThrow(/waitlistCapacity/);
  });

  it("is deterministic and constant time", () => {
    const input = { capacity: 10, approved: 4, pending: 3, waitlisted: 1 };
    expect(resolveCapacity(input)).toEqual(resolveCapacity(input));
  });
});

describe("waitlist resolver", () => {
  const entries = [
    { id: "a", sequence: 1, status: "approved" as const },
    { id: "b", sequence: 2, status: "pending" as const },
    { id: "c", sequence: 5, status: "waitlisted" as const },
    { id: "d", sequence: 3, status: "waitlisted" as const },
    { id: "e", sequence: 4, status: "withdrawn" as const },
    { id: "f", sequence: 6, status: "rejected" as const },
    { id: "g", sequence: 7, status: "cancelled" as const },
  ];

  it("derives FIFO positions from sequence, not from insertion order", () => {
    const result = resolveWaitlist({ entries, capacity: 2 });
    expect(result.waitlist).toEqual([
      { id: "d", sequence: 3, position: 1 },
      { id: "c", sequence: 5, position: 2 },
    ]);
  });

  it("promotes nobody while capacity is consumed", () => {
    const result = resolveWaitlist({ entries, capacity: 2 });
    expect(result.seatsAvailable).toBe(0);
    expect(result.nextPromotion).toBeNull();
    expect(result.promotionCandidates).toHaveLength(0);
    expect(result.capacity.consumed).toBe(2);
  });

  it("promotes the earliest sequence when a seat frees up", () => {
    const result = resolveWaitlist({ entries, capacity: 3 });
    expect(result.seatsAvailable).toBe(1);
    expect(result.nextPromotion?.id).toBe("d");
    expect(result.promotionCandidates.map((entry) => entry.id)).toEqual(["d"]);
  });

  it("promotes every waitlisted entry when capacity allows", () => {
    const result = resolveWaitlist({ entries, capacity: 10 });
    expect(result.promotionCandidates.map((entry) => entry.id)).toEqual(["d", "c"]);
    const unlimited = resolveWaitlist({ entries, capacity: null });
    expect(unlimited.seatsAvailable).toBe(2);
    expect(unlimited.promotionCandidates.map((entry) => entry.id)).toEqual(["d", "c"]);
  });

  it("counts checked_in and payment_pending as capacity consumers", () => {
    const result = resolveWaitlist({
      entries: [
        { id: "a", sequence: 1, status: "checked_in" },
        { id: "b", sequence: 2, status: "payment_pending" },
        { id: "c", sequence: 3, status: "waitlisted" },
      ],
      capacity: 2,
    });
    expect(result.capacity.consumed).toBe(2);
    expect(result.nextPromotion).toBeNull();
  });

  it("handles an empty list and exposes lookups", () => {
    const empty = resolveWaitlist({ entries: [], capacity: 5 });
    expect(empty.waitlist).toHaveLength(0);
    expect(empty.nextPromotion).toBeNull();
    expect(waitlistPosition(empty, "nobody")).toBeNull();

    const result = resolveWaitlist({ entries, capacity: 2 });
    expect(waitlistPosition(result, "c")).toBe(2);
    expect(waitlistPosition(result, "a")).toBeNull();
  });

  it("breaks equal sequences deterministically and validates input", () => {
    const tied = resolveWaitlist({
      entries: [
        { id: "z", sequence: 1, status: "waitlisted" },
        { id: "y", sequence: 1, status: "waitlisted" },
      ],
      capacity: 0,
    });
    expect(tied.waitlist.map((entry) => entry.id)).toEqual(["y", "z"]);
    expect(() => resolveWaitlist({ entries: null as never, capacity: 1 })).toThrow(TypeError);
    expect(() =>
      resolveWaitlist({
        entries: [{ id: "a", sequence: Number.NaN, status: "waitlisted" }],
        capacity: 1,
      }),
    ).toThrow(RangeError);
  });

  it("stores no positions: results are frozen derivations", () => {
    const result = resolveWaitlist({ entries, capacity: 2 });
    expect(Object.isFrozen(result.waitlist)).toBe(true);
    expect(Object.isFrozen(result.promotionCandidates)).toBe(true);
    const snapshot = structuredClone(entries);
    resolveWaitlist({ entries, capacity: 2 });
    expect(entries).toEqual(snapshot);
  });

  it("is deterministic and linear", () => {
    const many = Array.from({ length: 5000 }, (_, index) => ({
      id: `r${index}`,
      sequence: 5000 - index,
      status: "waitlisted" as const,
    }));
    const result = resolveWaitlist({ entries: many, capacity: 3 });
    expect(result.waitlist[0]!.id).toBe("r4999");
    expect(result.promotionCandidates).toHaveLength(3);
    expect(resolveWaitlist({ entries: many, capacity: 3 })).toEqual(result);
  });
});
