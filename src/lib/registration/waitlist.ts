// Phase 2.2 — FIFO waiting-list resolution (ADR-0027 §4).
//
// Positions are derived on read from the immutable `registrations.sequence`
// identity column; nothing is stored. Linear in the number of entries.

import { CAPACITY_CONSUMING_STATUSES } from "@/services/registration/registration.types";

import { resolveCapacity, type CapacityResult } from "./capacity";
import type { RegistrationStatus } from "./status";

export interface WaitlistEntryInput {
  id: string;
  /** Immutable monotonic submission order. */
  sequence: number;
  status: RegistrationStatus;
}

export interface WaitlistEntry {
  id: string;
  sequence: number;
  /** 1-based, derived — never stored. */
  position: number;
}

export interface WaitlistInput {
  entries: readonly WaitlistEntryInput[];
  /** `null` means unlimited. */
  capacity: number | null;
  waitlistEnabled?: boolean;
}

export interface WaitlistResult {
  /** Waitlisted entries in FIFO order with derived positions. */
  waitlist: readonly WaitlistEntry[];
  /** The single entry to promote next, or null. */
  nextPromotion: WaitlistEntry | null;
  /** Every entry a released seat can currently absorb, in FIFO order. */
  promotionCandidates: readonly WaitlistEntry[];
  seatsAvailable: number;
  capacity: CapacityResult;
}

const CONSUMING = new Set<RegistrationStatus>(CAPACITY_CONSUMING_STATUSES);

function assertSequence(entry: WaitlistEntryInput): void {
  if (typeof entry.sequence !== "number" || !Number.isFinite(entry.sequence)) {
    throw new RangeError(`entry "${entry.id}" has a non-numeric sequence`);
  }
}

/** Derives the current waiting list and the promotion frontier. */
export function resolveWaitlist(input: WaitlistInput): WaitlistResult {
  if (!Array.isArray(input.entries)) {
    throw new TypeError('"entries" must be an array');
  }

  let approved = 0;
  let pending = 0;
  const waiting: WaitlistEntryInput[] = [];

  for (const entry of input.entries) {
    assertSequence(entry);
    if (entry.status === "waitlisted") {
      waiting.push(entry);
      continue;
    }
    if (!CONSUMING.has(entry.status)) continue;
    if (entry.status === "approved" || entry.status === "checked_in") approved += 1;
    else pending += 1;
  }

  waiting.sort((a, b) => a.sequence - b.sequence || a.id.localeCompare(b.id));

  const waitlist: WaitlistEntry[] = waiting.map((entry, index) => ({
    id: entry.id,
    sequence: entry.sequence,
    position: index + 1,
  }));

  const capacity = resolveCapacity({
    capacity: input.capacity,
    approved,
    pending,
    waitlisted: waitlist.length,
    waitlistEnabled: input.waitlistEnabled ?? true,
  });

  const seatsAvailable = capacity.isUnlimited ? waitlist.length : capacity.availableSeats;
  const promotionCandidates = waitlist.slice(0, Math.min(seatsAvailable, waitlist.length));

  return {
    waitlist: Object.freeze(waitlist),
    nextPromotion: promotionCandidates[0] ?? null,
    promotionCandidates: Object.freeze(promotionCandidates),
    seatsAvailable,
    capacity,
  };
}

/** Position of one entry within the derived waiting list, or null. */
export function waitlistPosition(result: WaitlistResult, registrationId: string): number | null {
  const entry = result.waitlist.find((candidate) => candidate.id === registrationId);
  return entry ? entry.position : null;
}
