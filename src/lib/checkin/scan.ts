// Phase 6.0 Sprint 2 — scan evaluation (pure).
//
// The server reads the registration; this module decides what the organizer is
// allowed to do with it. Keeping the decision here makes every rule unit
// testable and keeps registration/payment ownership intact: we only read the
// statuses those subsystems already publish.

import {
  ATTENDANCE_CONFIRMED_STATUSES,
  ATTENDANCE_INACTIVE_STATUSES,
  isPaymentSettled,
  type CheckInMethod,
} from "@/lib/checkin/attendance";
import type { RegistrationStatus } from "@/services/registration/registration.types";

export type ScanFailureReason =
  | "invalid_qr"
  | "unknown_token"
  | "wrong_tournament"
  | "not_confirmed"
  | "payment_pending"
  | "cancelled"
  | "network";

/** The minimum a desk needs to recognise the player in front of them. */
export interface ScanPlayer {
  registration_id: string;
  full_name: string;
  registration_number: string | null;
  tournament_name: string | null;
  category: string | null;
  rating: number | null;
  payment_status: string | null;
  status: RegistrationStatus;
}

export interface ScanAttendance {
  checked_in_at: string | null;
  /** `true` when the current organizer performed the check-in. */
  checked_in_by_self: boolean;
  method: CheckInMethod | null;
}

export type ScanOutcome =
  | { kind: "ready"; player: ScanPlayer }
  | { kind: "already_checked_in"; player: ScanPlayer; attendance: ScanAttendance }
  | { kind: "error"; reason: ScanFailureReason; message: string };

export const SCAN_ERROR_MESSAGES: Readonly<Record<ScanFailureReason, string>> = Object.freeze({
  invalid_qr: "That code isn't a ChessManager registration pass.",
  unknown_token: "We couldn't find a registration for this pass.",
  wrong_tournament: "This pass belongs to a different tournament.",
  not_confirmed: "This registration isn't confirmed yet, so the player can't be checked in.",
  payment_pending: "Payment hasn't been approved for this registration yet.",
  cancelled: "This registration was cancelled or withdrawn.",
  network: "We couldn't reach the server. Check your connection and scan again.",
});

export function scanError(reason: ScanFailureReason): ScanOutcome {
  return { kind: "error", reason, message: SCAN_ERROR_MESSAGES[reason] };
}

/**
 * Payment/registration eligibility. Phase 6.0 Sprint 3 exposes this so manual
 * check-in reuses the *same* rules as QR scanning — the entry method never
 * changes who is allowed on the floor.
 */
export function eligibilityFailure(input: {
  status: RegistrationStatus;
  payment_status: string | null;
}): ScanFailureReason | null {
  if (ATTENDANCE_INACTIVE_STATUSES.includes(input.status)) return "cancelled";
  if (!ATTENDANCE_CONFIRMED_STATUSES.includes(input.status)) return "not_confirmed";
  if (!isPaymentSettled(input.payment_status)) return "payment_pending";
  return null;
}

/** Raw facts the server resolved for the scanned token. */
export interface ScanCandidate {
  player: ScanPlayer;
  tournament_id: string | null;
  /** `null` when the registration requires no payment. */
  payment_status: string | null;
  attendance: ScanAttendance | null;
  checked_in: boolean;
}

export function evaluateScanCandidate(candidate: ScanCandidate, tournamentId: string): ScanOutcome {
  const { player } = candidate;

  if (candidate.tournament_id !== tournamentId) return scanError("wrong_tournament");

  const failure = eligibilityFailure({
    status: player.status,
    payment_status: candidate.payment_status,
  });
  if (failure !== null) return scanError(failure);

  if (candidate.checked_in) {
    return {
      kind: "already_checked_in",
      player,
      attendance: candidate.attendance ?? {
        checked_in_at: null,
        checked_in_by_self: false,
        method: null,
      },
    };
  }

  return { kind: "ready", player };
}
