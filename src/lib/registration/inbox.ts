// Phase 2.5 — organizer registration inbox derivations (ADR-0027 §8).
//
// Pure TypeScript. Nothing here re-implements a Phase 2.2 rule: the status
// machine (`status.ts`), the capacity resolver (`capacity.ts`), the waiting-list
// resolver (`waitlist.ts`), the duplicate scorer (`duplicate-scoring.ts`) and
// the validation compiler (`validation.ts`) remain the single sources of truth.
// This module only shapes their output for the organizer inbox: query
// normalisation, badge derivation, priority ordering, timeline rendering and
// bulk-action planning.

import type {
  RegistrationEventRow,
  RegistrationJson,
  RegistrationSource,
} from "@/services/registration/registration.types";

import { resolveCapacity, type CapacityResult } from "./capacity";
import type { DuplicateConfidence } from "./duplicate-scoring";
import {
  allowedTransitions,
  evaluateTransition,
  type RegistrationStatus,
  type StatusTransition,
  type TransitionReasonCode,
} from "./status";
import { resolveWaitlist, type WaitlistResult } from "./waitlist";

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

export type InboxTab = "inbox" | "approved" | "waitlist" | "rejected";

export const INBOX_TABS: readonly InboxTab[] = Object.freeze([
  "inbox",
  "approved",
  "waitlist",
  "rejected",
]);

/** Which statuses each tab shows. Derived from the status machine's vocabulary. */
export const TAB_STATUSES: Readonly<Record<InboxTab, readonly RegistrationStatus[]>> =
  Object.freeze({
    inbox: Object.freeze<RegistrationStatus[]>(["pending", "payment_pending"]),
    approved: Object.freeze<RegistrationStatus[]>(["approved", "checked_in"]),
    waitlist: Object.freeze<RegistrationStatus[]>(["waitlisted"]),
    rejected: Object.freeze<RegistrationStatus[]>(["rejected", "cancelled", "withdrawn"]),
  });

export const TAB_LABELS: Readonly<Record<InboxTab, string>> = Object.freeze({
  inbox: "Inbox",
  approved: "Approved",
  waitlist: "Waitlist",
  rejected: "Rejected",
});

export function isInboxTab(value: unknown): value is InboxTab {
  return typeof value === "string" && (INBOX_TABS as readonly string[]).includes(value);
}

export function tabForStatus(status: RegistrationStatus): InboxTab {
  for (const tab of INBOX_TABS) {
    if (TAB_STATUSES[tab].includes(status)) return tab;
  }
  return "inbox";
}

// ---------------------------------------------------------------------------
// Query normalisation
// ---------------------------------------------------------------------------

export type InboxSortField = "submitted_at" | "full_name" | "status" | "rating" | "sequence";

export const INBOX_SORT_FIELDS: readonly InboxSortField[] = Object.freeze([
  "submitted_at",
  "full_name",
  "status",
  "rating",
  "sequence",
]);

/** Columns a free-text search covers. */
export const SEARCH_COLUMNS: readonly string[] = Object.freeze([
  "full_name",
  "normalized_name",
  "email",
  "phone",
  "registration_number",
  "external_id",
]);

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export interface InboxQueryInput {
  tab?: unknown;
  q?: unknown;
  page?: unknown;
  pageSize?: unknown;
  sort?: unknown;
  direction?: unknown;
  statuses?: unknown;
  sources?: unknown;
  club?: unknown;
  federation?: unknown;
  ratingMin?: unknown;
  ratingMax?: unknown;
  submittedFrom?: unknown;
  submittedTo?: unknown;
  duplicatesOnly?: unknown;
  minDuplicateScore?: unknown;
}

export interface NormalizedInboxQuery {
  tab: InboxTab;
  q: string;
  page: number;
  pageSize: number;
  sort: InboxSortField;
  direction: "asc" | "desc";
  statuses: readonly RegistrationStatus[];
  sources: readonly RegistrationSource[];
  club: string | null;
  federation: string | null;
  ratingMin: number | null;
  ratingMax: number | null;
  submittedFrom: string | null;
  submittedTo: string | null;
  duplicatesOnly: boolean;
  minDuplicateScore: number | null;
  /** Zero-based row offset for server pagination. */
  offset: number;
}

const SOURCES: readonly RegistrationSource[] = Object.freeze(["public", "organizer", "import"]);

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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function statusList(value: unknown, tab: InboxTab): readonly RegistrationStatus[] {
  const allowed = TAB_STATUSES[tab];
  if (!Array.isArray(value)) return allowed;
  const picked = value.filter(
    (item): item is RegistrationStatus =>
      typeof item === "string" && (allowed as readonly string[]).includes(item),
  );
  return picked.length > 0 ? Object.freeze(picked) : allowed;
}

/**
 * Clamps and defaults an untrusted inbox query. The output is the contract the
 * server pagination relies on: never an unbounded page size, never a negative
 * offset, never a sort column outside the indexed set.
 */
export function normalizeInboxQuery(input: InboxQueryInput = {}): NormalizedInboxQuery {
  const tab = isInboxTab(input.tab) ? input.tab : "inbox";
  const page = clamp(toInt(input.page) ?? 1, 1, 100_000);
  const pageSize = clamp(toInt(input.pageSize) ?? DEFAULT_PAGE_SIZE, 5, MAX_PAGE_SIZE);
  const sort =
    typeof input.sort === "string" && (INBOX_SORT_FIELDS as readonly string[]).includes(input.sort)
      ? (input.sort as InboxSortField)
      : "submitted_at";
  const direction = input.direction === "asc" ? "asc" : "desc";

  const ratingMinRaw = toInt(input.ratingMin);
  const ratingMaxRaw = toInt(input.ratingMax);
  const ratingMin = ratingMinRaw === null ? null : clamp(ratingMinRaw, 0, 4000);
  const ratingMax = ratingMaxRaw === null ? null : clamp(ratingMaxRaw, 0, 4000);

  const score = typeof input.minDuplicateScore === "number" ? input.minDuplicateScore : null;
  const sources = Array.isArray(input.sources)
    ? input.sources.filter((item): item is RegistrationSource =>
        typeof item === "string" ? (SOURCES as readonly string[]).includes(item) : false,
      )
    : [];

  return {
    tab,
    q: toText(input.q, 120) ?? "",
    page,
    pageSize,
    sort,
    direction,
    statuses: statusList(input.statuses, tab),
    sources: Object.freeze(sources),
    club: toText(input.club, 120),
    federation: toText(input.federation, 64),
    ratingMin:
      ratingMin !== null && ratingMax !== null ? Math.min(ratingMin, ratingMax) : ratingMin,
    ratingMax:
      ratingMin !== null && ratingMax !== null ? Math.max(ratingMin, ratingMax) : ratingMax,
    submittedFrom: toIsoDate(input.submittedFrom),
    submittedTo: toIsoDate(input.submittedTo),
    duplicatesOnly: input.duplicatesOnly === true,
    minDuplicateScore: score === null ? null : clamp(score, 0, 1),
    offset: (page - 1) * pageSize,
  };
}

/** True when any filter beyond the tab itself is active. */
export function hasActiveFilters(query: NormalizedInboxQuery): boolean {
  return (
    query.q !== "" ||
    query.sources.length > 0 ||
    query.club !== null ||
    query.federation !== null ||
    query.ratingMin !== null ||
    query.ratingMax !== null ||
    query.submittedFrom !== null ||
    query.submittedTo !== null ||
    query.duplicatesOnly ||
    query.minDuplicateScore !== null ||
    query.statuses.length !== TAB_STATUSES[query.tab].length
  );
}

/** Escapes a search term for a PostgREST `ilike` pattern. */
export function searchPattern(term: string): string {
  return `%${term.replace(/[\\%_,()]/g, "")}%`;
}

// ---------------------------------------------------------------------------
// Rows and badges
// ---------------------------------------------------------------------------

export interface InboxRow {
  id: string;
  sequence: number;
  registration_number: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  status: RegistrationStatus;
  source: RegistrationSource;
  rating: number | null;
  federation: string | null;
  club: string | null;
  submitted_at: string;
  reviewed_at: string | null;
  updated_at: string;
  /** 0..1, from the stored duplicate report. */
  duplicate_score: number | null;
  duplicate_confidence: DuplicateConfidence | null;
  edited: boolean;
  /** Derived on read from `sequence` — never stored (ADR-0003). */
  waitlist_position: number | null;
  /**
   * Phase 4.2 — the payment fact, read-only. Present only for payment-gated
   * forms; it never changes what the registration machine allows, it only
   * lets the inbox name the stage the registrant is actually waiting in.
   */
  payment_status?: string | null;
  /**
   * Phase 3 — set when this registration was created by an event-level
   * submission (public_submit_event_registration). The row is an ordinary
   * tournament registration; this only lets the inbox say where it came from.
   */
  parent_registration_id?: string | null;
}

/**
 * Phase 4.2 — the stage label the organizer sees. Pure presentation: it
 * combines the registration status (owned by the status machine) with the
 * payment fact (owned by the payment module) and invents neither.
 */
export function registrationStageLabel(
  status: RegistrationStatus,
  paymentStatus?: string | null,
): string {
  if (status === "payment_pending") {
    if (paymentStatus === "pending_verification") return "Awaiting payment verification";
    if (paymentStatus === "rejected") return "Payment rejected";
    if (paymentStatus === "approved") return "Payment approved";
    return "Payment pending";
  }
  return status.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export type InboxBadge =
  "new" | "duplicate" | "waitlisted" | "edited" | "incomplete" | "event_entry";

export const BADGE_LABELS: Readonly<Record<InboxBadge, string>> = Object.freeze({
  new: "New",
  duplicate: "Duplicate",
  waitlisted: "Waitlisted",
  edited: "Edited",
  incomplete: "Incomplete",
  event_entry: "Event entry",
});

/** A registration counts as "new" while it is unreviewed and recent. */
export const NEW_WINDOW_MS = 48 * 60 * 60 * 1000;

export interface BadgeOptions {
  /** Injected for determinism in tests. */
  now?: number;
  newWindowMs?: number;
}

export function deriveBadges(row: InboxRow, options: BadgeOptions = {}): readonly InboxBadge[] {
  const now = options.now ?? Date.now();
  const window = options.newWindowMs ?? NEW_WINDOW_MS;
  const badges: InboxBadge[] = [];

  const submitted = Date.parse(row.submitted_at);
  const unreviewed = row.reviewed_at === null && row.status === "pending";
  if (unreviewed && Number.isFinite(submitted) && now - submitted <= window) badges.push("new");
  if ((row.duplicate_score ?? 0) > 0) badges.push("duplicate");
  if (row.status === "waitlisted") badges.push("waitlisted");
  if (row.edited) badges.push("edited");
  if (row.email === null && row.phone === null) badges.push("incomplete");
  if ((row.parent_registration_id ?? null) !== null) badges.push("event_entry");

  return Object.freeze(badges);
}

const BADGE_WEIGHT: Readonly<Record<InboxBadge, number>> = Object.freeze({
  duplicate: 40,
  incomplete: 20,
  waitlisted: 10,
  new: 5,
  edited: 2,
  event_entry: 0,
});

/** Higher means "needs attention sooner". */
export function rowPriority(badges: readonly InboxBadge[]): number {
  return badges.reduce((total, badge) => total + BADGE_WEIGHT[badge], 0);
}

export interface DecoratedInboxRow extends InboxRow {
  badges: readonly InboxBadge[];
  priority: number;
  /** Human-facing number; falls back to the immutable sequence. */
  reference: string;
}

/** Stable, human-facing registration number for display. */
export function registrationReference(
  row: Pick<InboxRow, "registration_number" | "sequence">,
): string {
  return row.registration_number ?? `#${row.sequence}`;
}

export function decorateRows(
  rows: readonly InboxRow[],
  options: BadgeOptions = {},
): readonly DecoratedInboxRow[] {
  return rows.map((row) => {
    const badges = deriveBadges(row, options);
    return {
      ...row,
      badges,
      priority: rowPriority(badges),
      reference: registrationReference(row),
    };
  });
}

/**
 * Attention-first ordering *within* the server-supplied page. The server order
 * stays authoritative for pagination; this only lifts rows that need a decision
 * to the top of what the organizer is already looking at.
 */
export function sortByAttention(rows: readonly DecoratedInboxRow[]): readonly DecoratedInboxRow[] {
  return [...rows].sort(
    (a, b) => b.priority - a.priority || a.sequence - b.sequence || a.id.localeCompare(b.id),
  );
}

// ---------------------------------------------------------------------------
// Capacity + waiting list
// ---------------------------------------------------------------------------

export interface InboxCounts {
  pending: number;
  approved: number;
  waitlisted: number;
  rejected: number;
  total: number;
}

export interface CapacitySummary {
  capacity: number | null;
  approved: number;
  pending: number;
  waitlisted: number;
  remaining: number | null;
  isUnlimited: boolean;
  isFull: boolean;
  /** Waitlisted entries a released seat can absorb right now. */
  promotions: number;
  reason: string;
}

/** Delegates entirely to `resolveCapacity`; adds no arithmetic of its own. */
export function summarizeCapacity(input: {
  counts: InboxCounts;
  capacity: number | null;
  waitlistEnabled?: boolean;
}): CapacitySummary {
  const result: CapacityResult = resolveCapacity({
    capacity: input.capacity,
    approved: input.counts.approved,
    pending: input.counts.pending,
    waitlisted: input.counts.waitlisted,
    waitlistEnabled: input.waitlistEnabled ?? true,
  });
  return {
    capacity: result.capacity,
    approved: input.counts.approved,
    pending: input.counts.pending,
    waitlisted: result.waitlisted,
    remaining: result.remainingCapacity,
    isUnlimited: result.isUnlimited,
    isFull: result.isFull,
    promotions: result.isUnlimited
      ? result.waitlisted
      : Math.min(result.availableSeats, result.waitlisted),
    reason: result.reason,
  };
}

export interface WaitlistView {
  positions: ReadonlyMap<string, number>;
  promotionCandidates: ReadonlySet<string>;
  seatsAvailable: number;
}

/** Derives waiting-list positions from the FIFO resolver. */
export function deriveWaitlistView(
  entries: readonly { id: string; sequence: number; status: RegistrationStatus }[],
  capacity: number | null,
  waitlistEnabled = true,
): WaitlistView {
  const result: WaitlistResult = resolveWaitlist({ entries, capacity, waitlistEnabled });
  const positions = new Map<string, number>();
  for (const entry of result.waitlist) positions.set(entry.id, entry.position);
  return {
    positions,
    promotionCandidates: new Set(result.promotionCandidates.map((entry) => entry.id)),
    seatsAvailable: result.seatsAvailable,
  };
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export interface TimelineItem {
  id: string;
  eventType: string;
  label: string;
  detail: string | null;
  at: string;
  fromStatus: RegistrationStatus | null;
  toStatus: RegistrationStatus | null;
}

const EVENT_LABELS: Readonly<Record<string, string>> = Object.freeze({
  submitted: "Submitted",
  duplicate_detected: "Possible duplicate detected",
  edited: "Edited",
  reviewed: "Reviewed",
  approved: "Approved",
  rejected: "Rejected",
  waitlisted: "Waitlisted",
  promoted: "Promoted from waiting list",
  withdrawn: "Withdrawn",
  cancelled: "Cancelled",
  reopened: "Reopened",
  deleted: "Removed from the inbox",
  enrolled: "Enrolled in the tournament",
  // Reserved: later phases append to the same trail with no schema change.
  payment_uploaded: "Payment uploaded",
  payment_verified: "Payment verified",
  checked_in: "Checked in",
});

function humanize(eventType: string): string {
  return eventType
    .split("_")
    .filter(Boolean)
    .map((part, index) => (index === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(" ");
}

export function timelineLabel(eventType: string): string {
  return EVENT_LABELS[eventType] ?? humanize(eventType);
}

function payloadText(payload: Record<string, RegistrationJson> | undefined): string | null {
  if (!payload) return null;
  const note = payload["note"] ?? payload["reason"] ?? payload["message"];
  if (typeof note === "string" && note.trim() !== "") return note.trim();
  const confidence = payload["highestConfidence"];
  if (typeof confidence === "string") return `Confidence: ${confidence}`;
  const fields = payload["changed"];
  if (Array.isArray(fields) && fields.length > 0) {
    return `Changed: ${fields.filter((item) => typeof item === "string").join(", ")}`;
  }
  return null;
}

/** Oldest-first rendering of `registration_events`. */
export function buildTimeline(events: readonly RegistrationEventRow[]): readonly TimelineItem[] {
  return Object.freeze(
    [...events]
      .sort(
        (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
      )
      .map((event) => ({
        id: event.id,
        eventType: event.event_type,
        label: timelineLabel(event.event_type),
        detail: payloadText(event.payload),
        at: event.created_at,
        fromStatus: event.from_status,
        toStatus: event.to_status,
      })),
  );
}

// ---------------------------------------------------------------------------
// Duplicate report
// ---------------------------------------------------------------------------

export interface DuplicateReportMatch {
  candidateId: string;
  score: number;
  confidence: DuplicateConfidence;
  reason: string;
}

export interface StoredDuplicateReport {
  decision: "accept" | "warn" | "block";
  highestConfidence: DuplicateConfidence;
  score: number;
  matches: readonly DuplicateReportMatch[];
}

const CONFIDENCES: readonly DuplicateConfidence[] = Object.freeze([
  "exact",
  "high",
  "medium",
  "low",
  "none",
]);

function asConfidence(value: unknown): DuplicateConfidence {
  return typeof value === "string" && (CONFIDENCES as readonly string[]).includes(value)
    ? (value as DuplicateConfidence)
    : "none";
}

/**
 * Reads the duplicate report the Phase 2.4 write path stored on the
 * `duplicate_detected` event. Scoring is never redone here.
 */
export function parseDuplicateReport(payload: unknown): StoredDuplicateReport | null {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  const rawMatches = Array.isArray(record["matches"]) ? record["matches"] : [];
  const matches: DuplicateReportMatch[] = [];

  for (const item of rawMatches) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const match = item as Record<string, unknown>;
    const candidateId = typeof match["candidateId"] === "string" ? match["candidateId"] : null;
    if (candidateId === null) continue;
    matches.push({
      candidateId,
      score: typeof match["score"] === "number" ? match["score"] : 0,
      confidence: asConfidence(match["confidence"]),
      reason: typeof match["reason"] === "string" ? match["reason"] : "No matching fields",
    });
  }

  if (matches.length === 0) return null;
  matches.sort((a, b) => b.score - a.score || a.candidateId.localeCompare(b.candidateId));

  const decisionRaw = record["decision"];
  const decision =
    decisionRaw === "accept" || decisionRaw === "warn" || decisionRaw === "block"
      ? decisionRaw
      : "warn";

  return {
    decision,
    highestConfidence: asConfidence(record["highestConfidence"]),
    score: matches[0]!.score,
    matches: Object.freeze(matches),
  };
}

/** Finds the duplicate report on a registration's event trail, if any. */
export function duplicateReportFromEvents(
  events: readonly RegistrationEventRow[],
): StoredDuplicateReport | null {
  const latest = [...events]
    .filter((event) => event.event_type === "duplicate_detected")
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  return latest ? parseDuplicateReport(latest.payload) : null;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface InboxAction {
  to: RegistrationStatus;
  reason: TransitionReasonCode;
  label: string;
  description: string;
  /** Rejection must carry a reason (ADR-0027 §8). */
  requiresNote: boolean;
  destructive: boolean;
}

const ACTION_LABELS: Partial<Record<TransitionReasonCode, string>> = {
  approve: "Approve",
  waitlist: "Move to waitlist",
  reject: "Reject",
  withdraw: "Withdraw",
  cancel: "Cancel",
  reopen: "Reopen",
  promote: "Promote",
};

/** Phase 2 actions legal from a status, straight from the status machine. */
export function availableActions(status: RegistrationStatus): readonly InboxAction[] {
  return Object.freeze(
    allowedTransitions(status)
      .filter((transition: StatusTransition) => transition.phase === "phase_2")
      .filter((transition) => ACTION_LABELS[transition.reason] !== undefined)
      .map((transition) => ({
        to: transition.to,
        reason: transition.reason,
        label: ACTION_LABELS[transition.reason]!,
        description: transition.description,
        requiresNote: transition.reason === "reject",
        destructive: transition.reason === "reject" || transition.reason === "cancel",
      })),
  );
}

/** Editing is only allowed before a decision is recorded. */
export function canEditAnswers(status: RegistrationStatus): boolean {
  return status === "pending" || status === "payment_pending" || status === "waitlisted";
}

export interface BulkPlanEntry {
  id: string;
  reason: string;
}

export interface BulkPlan {
  to: RegistrationStatus;
  applicable: readonly string[];
  skipped: readonly BulkPlanEntry[];
}

/**
 * Splits a selection into rows the status machine accepts and rows it refuses,
 * so a bulk action never half-applies silently.
 */
export function planBulkTransition(
  rows: readonly Pick<InboxRow, "id" | "status">[],
  to: RegistrationStatus,
): BulkPlan {
  const applicable: string[] = [];
  const skipped: BulkPlanEntry[] = [];
  for (const row of rows) {
    const result = evaluateTransition(row.status, to);
    if (result.allowed) applicable.push(row.id);
    else skipped.push({ id: row.id, reason: result.message });
  }
  return { to, applicable: Object.freeze(applicable), skipped: Object.freeze(skipped) };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export const EXPORT_COLUMNS: readonly (keyof InboxRow)[] = Object.freeze([
  "registration_number",
  "sequence",
  "full_name",
  "email",
  "phone",
  "rating",
  "federation",
  "club",
  "status",
  "source",
  "submitted_at",
]);

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Deterministic CSV of the selected rows. Client-side only; no PII leaves RLS. */
export function toCsv(rows: readonly InboxRow[]): string {
  const header = EXPORT_COLUMNS.join(",");
  const body = rows.map((row) => EXPORT_COLUMNS.map((column) => csvCell(row[column])).join(","));
  return [header, ...body].join("\n");
}
