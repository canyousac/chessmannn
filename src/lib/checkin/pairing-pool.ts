// Phase 6.0 Sprint 5 — check-in → pairing hand-off (pure domain).
//
// The pairing engine is a black box: it keeps owning Swiss/Round Robin,
// colours, byes and history. This module only decides WHICH players are
// allowed to enter it, reusing the *existing* check-in eligibility rules from
// `attendance.ts` so there is never a second payment or attendance rule.

import {
  ATTENDANCE_CONFIRMED_STATUSES,
  ATTENDANCE_INACTIVE_STATUSES,
  isPaymentSettled,
} from "./attendance";
import type { RegistrationStatus } from "@/services/registration/registration.types";

/** The minimum a registration must expose to be judged for the pairing pool. */
export interface PoolRegistration {
  registration_id: string;
  /** Enrolled player this registration maps to; `null` = not enrolled yet. */
  player_id: string | null;
  status: RegistrationStatus;
  payment_status: string | null;
  checked_in: boolean;
}

export interface PairingPool {
  /** Player ids allowed into the pairing engine. */
  eligiblePlayerIds: string[];
  /** Confirmed + payment-eligible + not cancelled, regardless of attendance. */
  confirmedCount: number;
  checkedInCount: number;
  /** Confirmed players still to arrive — they must not be paired. */
  notCheckedInCount: number;
}

function isCancelled(row: PoolRegistration): boolean {
  return ATTENDANCE_INACTIVE_STATUSES.includes(row.status);
}

function isConfirmedStatus(row: PoolRegistration): boolean {
  return ATTENDANCE_CONFIRMED_STATUSES.includes(row.status);
}

/**
 * A registration may be paired only when it is confirmed, payment-eligible,
 * not cancelled and physically checked in (`registration_checkins.checked_in`).
 */
export function isPairingEligible(row: PoolRegistration): boolean {
  return (
    row.player_id !== null &&
    !isCancelled(row) &&
    isConfirmedStatus(row) &&
    isPaymentSettled(row.payment_status) &&
    row.checked_in === true
  );
}

export function resolvePairingPool(rows: readonly PoolRegistration[]): PairingPool {
  const eligible = new Set<string>();
  let confirmedCount = 0;
  let checkedInCount = 0;

  for (const row of rows) {
    if (isCancelled(row) || !isConfirmedStatus(row) || !isPaymentSettled(row.payment_status)) {
      continue;
    }
    confirmedCount += 1;
    if (row.checked_in === true) {
      checkedInCount += 1;
      if (row.player_id) eligible.add(row.player_id);
    }
  }

  return {
    eligiblePlayerIds: [...eligible],
    confirmedCount,
    checkedInCount,
    notCheckedInCount: Math.max(confirmedCount - checkedInCount, 0),
  };
}

export const NO_CHECKED_IN_PLAYERS_MESSAGE =
  "Every player is marked not checked in. Mark players checked in before generating a round.";
