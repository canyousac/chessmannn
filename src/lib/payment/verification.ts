// Phase 3.5 — organizer payment verification engine (ADR-0028 §6).
//
// Pure TypeScript: no React, no Supabase, no server functions. Nothing here
// re-implements an earlier rule. The payment state machine (`status.ts`) stays
// the single authority on transitions, and this module only shapes it for the
// organizer workspace: tabs, query clamping, bulk planning and the payment
// timeline. Proof screenshots are read by a human — there is no extraction
// engine (ADR-0033).

import {
  evaluatePaymentTransition,
  isReachableNow,
  type PaymentTransitionReason,
  type PaymentTransitionResult,
} from "./status";
import type { PaymentStatus } from "./types";

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

export type VerificationTab = "pending" | "approved" | "rejected" | "needs_reupload";

export const VERIFICATION_TABS: readonly VerificationTab[] = Object.freeze([
  "pending",
  "approved",
  "rejected",
  "needs_reupload",
]);

export const VERIFICATION_TAB_LABELS: Readonly<Record<VerificationTab, string>> = Object.freeze({
  pending: "Pending verification",
  approved: "Approved",
  rejected: "Rejected",
  needs_reupload: "Needs re-upload",
});

/**
 * Which payment statuses each tab shows. "Needs re-upload" is not a fifth
 * status: a re-upload request returns the payment to `submitted`, so the tab is
 * `submitted` rows and the pending tab excludes them.
 */
export const VERIFICATION_TAB_STATUSES: Readonly<
  Record<VerificationTab, readonly PaymentStatus[]>
> = Object.freeze({
  pending: Object.freeze<PaymentStatus[]>(["pending_verification"]),
  approved: Object.freeze<PaymentStatus[]>(["approved"]),
  rejected: Object.freeze<PaymentStatus[]>(["rejected"]),
  needs_reupload: Object.freeze<PaymentStatus[]>(["submitted"]),
});

export function isVerificationTab(value: unknown): value is VerificationTab {
  return typeof value === "string" && (VERIFICATION_TABS as readonly string[]).includes(value);
}

export function tabForPaymentStatus(status: PaymentStatus): VerificationTab {
  for (const tab of VERIFICATION_TABS) {
    if (VERIFICATION_TAB_STATUSES[tab].includes(status)) return tab;
  }
  return "pending";
}

// ---------------------------------------------------------------------------
// Query normalisation
// ---------------------------------------------------------------------------

export type VerificationSortField = "submitted_at" | "amount" | "registration_number";

export const VERIFICATION_SORT_FIELDS: readonly VerificationSortField[] = Object.freeze([
  "submitted_at",
  "amount",
  "registration_number",
]);

/** Columns free-text search covers, resolved server side. */
export const VERIFICATION_SEARCH_COLUMNS: readonly string[] = Object.freeze([
  "registration_number",
  "full_name",
  "phone",
  "utr",
]);

export const VERIFICATION_PAGE_SIZE = 25;
export const VERIFICATION_MAX_PAGE_SIZE = 100;

export interface VerificationQueryInput {
  tab?: unknown;
  q?: unknown;
  page?: unknown;
  pageSize?: unknown;
  sort?: unknown;
  direction?: unknown;
  submittedFrom?: unknown;
  submittedTo?: unknown;
}

export interface NormalizedVerificationQuery {
  tab: VerificationTab;
  q: string;
  page: number;
  pageSize: number;
  sort: VerificationSortField;
  direction: "asc" | "desc";
  statuses: readonly PaymentStatus[];
  submittedFrom: string | null;
  submittedTo: string | null;
  offset: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Math.trunc(Number(value));
  }
  return null;
}

function toText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, max);
}

function toIsoDate(value: unknown): string | null {
  const text = toText(value, 32);
  if (text === null) return null;
  return Number.isNaN(Date.parse(text)) ? null : text;
}

/**
 * Clamps and defaults an untrusted inbox query. The output is the contract the
 * server pagination relies on: never an unbounded page size, never a negative
 * offset, never a sort column outside the indexed set.
 */
export function normalizeVerificationQuery(
  input: VerificationQueryInput = {},
): NormalizedVerificationQuery {
  const tab = isVerificationTab(input.tab) ? input.tab : "pending";
  const page = clamp(toInt(input.page) ?? 1, 1, 100_000);
  const pageSize = clamp(
    toInt(input.pageSize) ?? VERIFICATION_PAGE_SIZE,
    5,
    VERIFICATION_MAX_PAGE_SIZE,
  );
  const sort =
    typeof input.sort === "string" &&
    (VERIFICATION_SORT_FIELDS as readonly string[]).includes(input.sort)
      ? (input.sort as VerificationSortField)
      : "submitted_at";
  const direction = input.direction === "asc" ? "asc" : "desc";

  return {
    tab,
    q: toText(input.q, 120) ?? "",
    page,
    pageSize,
    sort,
    direction,
    statuses: VERIFICATION_TAB_STATUSES[tab],
    submittedFrom: toIsoDate(input.submittedFrom),
    submittedTo: toIsoDate(input.submittedTo),
    offset: (page - 1) * pageSize,
  };
}

export function hasActiveVerificationFilters(query: NormalizedVerificationQuery): boolean {
  return query.q !== "" || query.submittedFrom !== null || query.submittedTo !== null;
}

/** Escapes a search term for a PostgREST `ilike` pattern. */
export function verificationSearchPattern(term: string): string {
  return `%${term.replace(/[\\%_,()]/g, "")}%`;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

export type PaymentDecision = "approve" | "reject" | "request_reupload";

export const PAYMENT_DECISIONS: readonly PaymentDecision[] = Object.freeze([
  "approve",
  "reject",
  "request_reupload",
]);

export const PAYMENT_DECISION_LABELS: Readonly<Record<PaymentDecision, string>> = Object.freeze({
  approve: "Approve payment",
  reject: "Reject payment",
  request_reupload: "Request re-upload",
});

const DECISION_TARGET: Readonly<
  Record<PaymentDecision, { to: PaymentStatus; reason: PaymentTransitionReason }>
> = Object.freeze({
  approve: { to: "approved", reason: "verify" },
  reject: { to: "rejected", reason: "reject" },
  request_reupload: { to: "submitted", reason: "request_reupload" },
});

export function isPaymentDecision(value: unknown): value is PaymentDecision {
  return typeof value === "string" && (PAYMENT_DECISIONS as readonly string[]).includes(value);
}

export function decisionTargetStatus(decision: PaymentDecision): PaymentStatus {
  return DECISION_TARGET[decision].to;
}

export interface DecisionEvaluation extends PaymentTransitionResult {
  decision: PaymentDecision;
  from: PaymentStatus;
  to: PaymentStatus;
  /** True when a free-text reason must accompany the decision. */
  requiresNote: boolean;
}

/**
 * The single place a decision becomes a transition. Delegates legality to the
 * existing state machine — this module never decides what is allowed.
 */
export function evaluatePaymentDecision(
  from: PaymentStatus,
  decision: PaymentDecision,
): DecisionEvaluation {
  const target = DECISION_TARGET[decision];
  const result = evaluatePaymentTransition(from, target.to, target.reason);
  const reachable = result.allowed && isReachableNow(from, target.to);
  return {
    ...result,
    allowed: reachable,
    message: reachable ? result.message : (result.message ?? "Transition unavailable"),
    decision,
    from,
    to: target.to,
    requiresNote: decision !== "approve",
  };
}

/** Decisions an organizer can take on a payment in this status, right now. */
export function availableDecisions(from: PaymentStatus): readonly PaymentDecision[] {
  return Object.freeze(
    PAYMENT_DECISIONS.filter((decision) => evaluatePaymentDecision(from, decision).allowed),
  );
}

// ---------------------------------------------------------------------------
// Bulk planning
// ---------------------------------------------------------------------------

export interface BulkCandidate {
  id: string;
  status: PaymentStatus;
}

export interface BulkPlan {
  decision: PaymentDecision;
  eligible: readonly string[];
  skipped: readonly { id: string; reason: string }[];
}

/** Bulk actions apply only to selections the state machine already allows. */
export function planBulkDecision(
  candidates: readonly BulkCandidate[],
  decision: PaymentDecision,
): BulkPlan {
  const eligible: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const candidate of candidates) {
    const evaluation = evaluatePaymentDecision(candidate.status, decision);
    if (evaluation.allowed) eligible.push(candidate.id);
    else skipped.push({ id: candidate.id, reason: evaluation.message });
  }
  return Object.freeze({
    decision,
    eligible: Object.freeze(eligible),
    skipped: Object.freeze(skipped),
  });
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export type PaymentTimelineEventType =
  | "payment_submitted"
  | "payment_reviewed"
  | "payment_approved"
  | "payment_rejected"
  | "payment_reupload_requested";

export const PAYMENT_TIMELINE_LABELS: Readonly<Record<PaymentTimelineEventType, string>> =
  Object.freeze({
    payment_submitted: "Payment submitted",
    payment_reviewed: "Reviewed",
    payment_approved: "Payment approved",
    payment_rejected: "Payment rejected",
    payment_reupload_requested: "Re-upload requested",
  });

export function isPaymentTimelineEvent(value: string): value is PaymentTimelineEventType {
  return Object.prototype.hasOwnProperty.call(PAYMENT_TIMELINE_LABELS, value);
}

/** The audit row shape shared with `registration_events`. */
export interface PaymentEventRow {
  id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}

export interface PaymentTimelineItem {
  id: string;
  eventType: string;
  label: string;
  detail: string | null;
  actor: string | null;
  at: string;
  fromStatus: string | null;
  toStatus: string | null;
}

export function eventLabel(eventType: string): string {
  if (isPaymentTimelineEvent(eventType)) return PAYMENT_TIMELINE_LABELS[eventType];
  return eventType.replace(/_/g, " ").replace(/^\w/, (char) => char.toUpperCase());
}

/** Oldest first, ties broken by id so the render order is deterministic. */
export function buildPaymentTimeline(
  events: readonly PaymentEventRow[],
): readonly PaymentTimelineItem[] {
  return Object.freeze(
    [...events]
      .sort(
        (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
      )
      .map((event) =>
        Object.freeze({
          id: event.id,
          eventType: event.event_type,
          label: eventLabel(event.event_type),
          detail: event.note,
          actor: event.actor_name,
          at: event.created_at,
          fromStatus: event.from_status,
          toStatus: event.to_status,
        }),
      ),
  );
}

/** The audit record written for every organizer decision. */
export interface PaymentAuditEntry {
  reviewer: string;
  at: string;
  decision: PaymentDecision;
  note: string | null;
  previousStatus: PaymentStatus;
  newStatus: PaymentStatus;
}

export function buildAuditEntry(input: {
  reviewer: string;
  at: string;
  decision: PaymentDecision;
  note?: string | null;
  previousStatus: PaymentStatus;
}): PaymentAuditEntry {
  return Object.freeze({
    reviewer: input.reviewer,
    at: input.at,
    decision: input.decision,
    note: input.note ?? null,
    previousStatus: input.previousStatus,
    newStatus: decisionTargetStatus(input.decision),
  });
}

// ---------------------------------------------------------------------------
// Proof viewer
// ---------------------------------------------------------------------------

export const PROOF_MIN_ZOOM = 0.25;
export const PROOF_MAX_ZOOM = 4;
export const PROOF_ZOOM_STEP = 0.25;

export type ProofFit = "width" | "height" | "none";

export function clampProofZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(PROOF_MAX_ZOOM, Math.max(PROOF_MIN_ZOOM, Math.round(value * 100) / 100));
}

/** Rotation is always one of the four right angles. */
export function nextRotation(current: number, delta: number): number {
  const next = (Math.round((current + delta) / 90) * 90) % 360;
  return next < 0 ? next + 360 : next;
}
