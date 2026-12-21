// Registration Center — context-aware review routing (UI only).
//
// Which review screen should open first for a given registration? The decision
// reuses the existing payment engine (`resolvePaymentRequirement`) and the
// existing tournament payment settings; nothing new is configured here and no
// workflow, status or transition is changed.

import { resolvePaymentRequirement } from "@/lib/payment/requirement";
import type { TournamentPaymentSettings } from "@/lib/payment/types";
import type { DecoratedInboxRow } from "@/lib/registration/inbox";

/** The row shape returned by `getTournamentPaymentSettings`. */
export interface TournamentPaymentSettingsLike {
  provider: string | null;
  entry_fee: number | string | null;
  currency: string | null;
  custom_instructions?: string | null;
  allow_free_registration?: boolean | null;
}

/**
 * True when this tournament collects money, i.e. payment approval is the single
 * organizer approval ("payment-first"). Derived from the existing engine.
 */
export function isPaymentFirstTournament(
  settings: TournamentPaymentSettingsLike | null | undefined,
): boolean {
  if (!settings) return false;
  const normalized: TournamentPaymentSettings = {
    provider: (settings.provider as TournamentPaymentSettings["provider"]) ?? null,
    entryFee: Number(settings.entry_fee ?? 0),
    currency: settings.currency ?? "INR",
    customInstructions: settings.custom_instructions ?? null,
    allowFreeRegistration: settings.allow_free_registration ?? false,
  };
  return resolvePaymentRequirement({ settings: normalized, method: null }).required;
}

export type ReviewTarget = "payment" | "registration";

/**
 * Where the primary Review action should go for one row. Paid tournaments open
 * Payment Review as long as the row actually has a payment to look at.
 */
export function reviewTargetFor(row: DecoratedInboxRow, paymentFirst: boolean): ReviewTarget {
  if (!paymentFirst) return "registration";
  return row.payment_status === null ? "registration" : "payment";
}

export function reviewActionLabel(target: ReviewTarget): string {
  return target === "payment" ? "Review payment" : "Review registration";
}

/**
 * Workflow-aware status wording for the inbox. Falls back to `null` so the
 * caller keeps using the existing stage label.
 */
export function workflowBadgeLabel(row: {
  status: string;
  payment_status: string | null;
}): string | null {
  if (row.status === "pending") return "Awaiting registration review";
  if (row.status === "payment_pending") {
    if (row.payment_status === "pending_verification") return "Awaiting payment review";
    if (row.payment_status === "rejected") return "Payment rejected";
    if (row.payment_status === "approved") return "Payment approved";
    return "Awaiting payment";
  }
  return null;
}

/**
 * What to search for in the Payments workspace when jumping from a
 * registration. The payment search matches registration number, player name,
 * phone and UTR — the sequence fallback (`#12`) matches nothing there.
 */
export function paymentSearchRef(row: {
  registration_number: string | null;
  full_name: string;
}): string {
  return row.registration_number ?? row.full_name;
}
