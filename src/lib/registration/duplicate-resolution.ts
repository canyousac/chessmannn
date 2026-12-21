// Phase 2.6 — duplicate resolution (pure engine).
//
// Detection and scoring are unchanged (Phase 2.2 `duplicate-scoring.ts`); the
// stored report is unchanged (Phase 2.5 `inbox.ts`). This module only decides
// what an organizer may *do* about a flagged registration, and it decides it by
// asking the Phase 2.2 status machine — never by encoding a second rule.

import type { StoredDuplicateReport } from "./inbox";
import { evaluateTransition, type RegistrationStatus } from "./status";
import type { RegistrationAnswers } from "./validation";

export type DuplicateResolutionAction =
  "approve_anyway" | "reject_duplicate" | "merge" | "keep_both";

export const DUPLICATE_RESOLUTION_ACTIONS: readonly DuplicateResolutionAction[] = Object.freeze([
  "approve_anyway",
  "reject_duplicate",
  "merge",
  "keep_both",
]);

export interface DuplicateResolutionOption {
  action: DuplicateResolutionAction;
  label: string;
  description: string;
  /** Status the reviewed registration ends up in; `null` when it does not move. */
  to: RegistrationStatus | null;
  requiresNote: boolean;
  /** Merge needs the organizer to pick which existing entry to merge into. */
  requiresTarget: boolean;
  destructive: boolean;
  available: boolean;
  /** Why the action is unavailable, straight from the status machine. */
  unavailableReason: string | null;
}

const DEFINITIONS: Readonly<
  Record<
    DuplicateResolutionAction,
    Omit<DuplicateResolutionOption, "available" | "unavailableReason">
  >
> = Object.freeze({
  approve_anyway: {
    action: "approve_anyway",
    label: "Approve anyway",
    description: "Treat this as a distinct player and approve it.",
    to: "approved",
    requiresNote: false,
    requiresTarget: false,
    destructive: false,
  },
  reject_duplicate: {
    action: "reject_duplicate",
    label: "Reject duplicate",
    description: "Reject this entry and keep the earlier registration.",
    to: "rejected",
    requiresNote: true,
    requiresTarget: false,
    destructive: true,
  },
  merge: {
    action: "merge",
    label: "Merge registrations",
    description: "Fill any gaps in the earlier registration from this one, then cancel this entry.",
    to: "cancelled",
    requiresNote: false,
    requiresTarget: true,
    destructive: true,
  },
  keep_both: {
    action: "keep_both",
    label: "Keep both",
    description: "Dismiss the duplicate flag and leave both registrations as they are.",
    to: null,
    requiresNote: false,
    requiresTarget: false,
    destructive: false,
  },
});

/**
 * The resolution options legal from a status. Availability is the status
 * machine's verdict, so the UI can never offer a move SQL would refuse.
 */
export function duplicateResolutionOptions(
  status: RegistrationStatus,
): readonly DuplicateResolutionOption[] {
  return Object.freeze(
    DUPLICATE_RESOLUTION_ACTIONS.map((action) => {
      const definition = DEFINITIONS[action];
      if (definition.to === null) {
        return { ...definition, available: true, unavailableReason: null };
      }
      const verdict = evaluateTransition(status, definition.to);
      return {
        ...definition,
        available: verdict.allowed,
        unavailableReason: verdict.allowed ? null : verdict.message,
      };
    }),
  );
}

export function duplicateResolutionOption(
  status: RegistrationStatus,
  action: DuplicateResolutionAction,
): DuplicateResolutionOption {
  return duplicateResolutionOptions(status).find((option) => option.action === action)!;
}

export interface DuplicateResolutionPlan {
  action: DuplicateResolutionAction;
  /** Status transition to apply, or `null` for `keep_both`. */
  to: RegistrationStatus | null;
  /** Registration the answers are merged into; only set for `merge`. */
  mergeInto: string | null;
  note: string | null;
  ok: boolean;
  error: string | null;
}

export interface DuplicateResolutionInput {
  action: DuplicateResolutionAction;
  status: RegistrationStatus;
  note?: string | null;
  mergeInto?: string | null;
}

/** Validates a requested resolution before anything is written. */
export function planDuplicateResolution(input: DuplicateResolutionInput): DuplicateResolutionPlan {
  const option = duplicateResolutionOption(input.status, input.action);
  const note = input.note?.trim() ?? "";
  const mergeInto = input.mergeInto?.trim() ?? "";

  const base: DuplicateResolutionPlan = {
    action: input.action,
    to: option.to,
    mergeInto: mergeInto === "" ? null : mergeInto,
    note: note === "" ? null : note,
    ok: true,
    error: null,
  };

  if (!option.available) {
    return { ...base, ok: false, error: option.unavailableReason ?? "This action is not allowed." };
  }
  if (option.requiresNote && note === "") {
    return { ...base, ok: false, error: "A reason is required." };
  }
  if (option.requiresTarget && mergeInto === "") {
    return { ...base, ok: false, error: "Choose the registration to merge into." };
  }
  return base;
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

export interface MergePlan {
  answers: RegistrationAnswers;
  /** Keys the merge filled in on the target. */
  filled: readonly string[];
  /** Keys where both entries hold a different value; the target's value wins. */
  conflicts: readonly string[];
}

/**
 * Additive merge: the surviving registration keeps every answer it already has
 * and only gains the ones it is missing. Conflicts are reported, never
 * silently overwritten.
 */
export function planMergeAnswers(
  target: RegistrationAnswers,
  source: RegistrationAnswers,
): MergePlan {
  const answers: RegistrationAnswers = { ...target };
  const filled: string[] = [];
  const conflicts: string[] = [];

  for (const key of Object.keys(source).sort()) {
    const incoming = source[key];
    if (isBlank(incoming)) continue;
    if (isBlank(answers[key])) {
      answers[key] = incoming;
      filled.push(key);
    } else if (JSON.stringify(answers[key]) !== JSON.stringify(incoming)) {
      conflicts.push(key);
    }
  }

  return { answers, filled: Object.freeze(filled), conflicts: Object.freeze(conflicts) };
}

// ---------------------------------------------------------------------------
// Presentation
// ---------------------------------------------------------------------------

export interface DuplicateMatchView {
  candidateId: string;
  score: number;
  confidence: string;
  reason: string;
  /** Field names the scorer matched on, parsed out of the stored reason. */
  matchedFields: readonly string[];
}

/**
 * Reads the stored report for display. Matched fields come from the reason the
 * scorer wrote at detection time; they are never re-derived.
 */
export function duplicateMatchViews(report: StoredDuplicateReport): readonly DuplicateMatchView[] {
  return Object.freeze(
    report.matches.map((match) => ({
      candidateId: match.candidateId,
      score: match.score,
      confidence: match.confidence,
      reason: match.reason,
      matchedFields: Object.freeze(
        match.reason.startsWith("Matches on ")
          ? match.reason
              .slice("Matches on ".length)
              .split(",")
              .map((part) => part.trim())
              .filter((part) => part !== "")
          : [],
      ),
    })),
  );
}
