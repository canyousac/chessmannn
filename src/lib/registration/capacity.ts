// Phase 2.2 — capacity resolution (ADR-0027 §4).
//
// Constant time, pure, no stored counters. Capacity consumers are
// `pending + approved` (plus the reserved `payment_pending` / `checked_in`
// statuses, which are the same seats under a different label).

export type CapacityDecision = "accept" | "waitlist" | "reject";

export interface CapacityInput {
  /** `null` means unlimited. */
  capacity: number | null;
  approved: number;
  pending: number;
  waitlisted?: number;
  /** When false, a full event rejects rather than waitlists. Default true. */
  waitlistEnabled?: boolean;
  /** Optional cap on how long the waiting list may grow. */
  waitlistCapacity?: number | null;
}

export interface CapacityResult {
  capacity: number | null;
  /** Seats held by `pending + approved`. */
  consumed: number;
  /** Seats a new registration could take right now (0 when full). */
  availableSeats: number;
  /** `capacity - consumed`, negative when oversold. `null` when unlimited. */
  remainingCapacity: number | null;
  waitlisted: number;
  isUnlimited: boolean;
  isFull: boolean;
  decision: CapacityDecision;
  reason: string;
}

function requireCount(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`"${name}" must be a non-negative integer`);
  }
  return value;
}

/** Resolves whether the next registration is accepted, waitlisted or rejected. */
export function resolveCapacity(input: CapacityInput): CapacityResult {
  const approved = requireCount(input.approved, "approved");
  const pending = requireCount(input.pending, "pending");
  const waitlisted = requireCount(input.waitlisted ?? 0, "waitlisted");
  const waitlistEnabled = input.waitlistEnabled ?? true;
  const waitlistCapacity = input.waitlistCapacity ?? null;

  if (input.capacity !== null && input.capacity !== undefined) {
    requireCount(input.capacity, "capacity");
  }
  if (waitlistCapacity !== null) requireCount(waitlistCapacity, "waitlistCapacity");

  const consumed = approved + pending;
  const capacity = input.capacity ?? null;
  const isUnlimited = capacity === null;

  if (isUnlimited) {
    return {
      capacity: null,
      consumed,
      availableSeats: Number.POSITIVE_INFINITY,
      remainingCapacity: null,
      waitlisted,
      isUnlimited: true,
      isFull: false,
      decision: "accept",
      reason: "No capacity limit is set",
    };
  }

  const remainingCapacity = capacity - consumed;
  const availableSeats = Math.max(0, remainingCapacity);
  const isFull = availableSeats === 0;

  if (!isFull) {
    return {
      capacity,
      consumed,
      availableSeats,
      remainingCapacity,
      waitlisted,
      isUnlimited: false,
      isFull: false,
      decision: "accept",
      reason: `${availableSeats} of ${capacity} seats available`,
    };
  }

  if (!waitlistEnabled) {
    return {
      capacity,
      consumed,
      availableSeats: 0,
      remainingCapacity,
      waitlisted,
      isUnlimited: false,
      isFull: true,
      decision: "reject",
      reason: "Registration is full and the waiting list is disabled",
    };
  }

  if (waitlistCapacity !== null && waitlisted >= waitlistCapacity) {
    return {
      capacity,
      consumed,
      availableSeats: 0,
      remainingCapacity,
      waitlisted,
      isUnlimited: false,
      isFull: true,
      decision: "reject",
      reason: "Registration and the waiting list are both full",
    };
  }

  return {
    capacity,
    consumed,
    availableSeats: 0,
    remainingCapacity,
    waitlisted,
    isUnlimited: false,
    isFull: true,
    decision: "waitlist",
    reason: `Registration is full; next entry joins the waiting list at position ${waitlisted + 1}`,
  };
}

/** How many waitlisted entries a released seat count can absorb. */
export function promotableSeats(result: CapacityResult): number {
  if (result.isUnlimited) return result.waitlisted;
  return Math.min(result.availableSeats, result.waitlisted);
}
