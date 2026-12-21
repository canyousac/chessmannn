// Phase 7.5 — organizer inbox buckets and status organization.
//
// Pure. Display/query classification only: no payment status is created,
// renamed or transitioned here, the payment state machine (`status.ts`) stays
// the single authority, and the database enum is untouched. The organizer inbox
// was originally built around manual verification, so `submitted` meant
// "needs re-upload". That reading is wrong for a gateway (Cashfree) payment,
// where `submitted` means the participant has not completed the hosted
// checkout yet — i.e. "Awaiting payment".
//
// Classification is therefore driven by (method/provider, status) together,
// never by status alone. Method-awareness comes from the stored `method`
// column through `isGatewayPaymentMethod` (Phase 7.3 projection), never from
// whether a screenshot happens to exist.
//
// Manual buckets are byte-for-byte the existing behaviour:
//   pending_verification -> manual verification
//   submitted            -> needs re-upload
//   approved             -> paid
//   rejected             -> failed
// Gateway buckets never include a manual bucket:
//   submitted            -> awaiting payment
//   pending_verification -> awaiting payment
//   approved             -> paid
//   rejected             -> failed

import { isGatewayPaymentMethod } from "./participantWording";
import type { PaymentMethod, PaymentStatus } from "./types";

// ---------------------------------------------------------------------------
// Buckets
// ---------------------------------------------------------------------------

/** Where a single payment belongs in the organizer inbox. */
export type OrganizerInboxBucket =
  "manual_verification" | "awaiting_payment" | "paid" | "failed" | "needs_reupload";

/** The organizer-facing views (buckets plus the unfiltered view). */
export type OrganizerInboxView = "all" | OrganizerInboxBucket;

export const ORGANIZER_INBOX_BUCKETS: readonly OrganizerInboxBucket[] = Object.freeze([
  "manual_verification",
  "awaiting_payment",
  "paid",
  "failed",
  "needs_reupload",
]);

export const ORGANIZER_INBOX_VIEWS: readonly OrganizerInboxView[] = Object.freeze([
  "all",
  ...ORGANIZER_INBOX_BUCKETS,
]);

export const ORGANIZER_INBOX_VIEW_LABELS: Readonly<Record<OrganizerInboxView, string>> =
  Object.freeze({
    all: "All",
    manual_verification: "Manual verification",
    awaiting_payment: "Awaiting payment",
    paid: "Paid",
    failed: "Failed",
    needs_reupload: "Needs re-upload",
  });

export function isOrganizerInboxView(value: unknown): value is OrganizerInboxView {
  return typeof value === "string" && (ORGANIZER_INBOX_VIEWS as readonly string[]).includes(value);
}

export function organizerInboxViewLabel(view: OrganizerInboxView): string {
  return ORGANIZER_INBOX_VIEW_LABELS[view];
}

// ---------------------------------------------------------------------------
// Method scope
// ---------------------------------------------------------------------------

/** Which payment methods a view/filter covers. `none` is an empty result. */
export type OrganizerMethodScope = "any" | "manual" | "gateway" | "none";

/** The read-only method filter offered next to the views. */
export type OrganizerMethodFilter = "all" | "manual" | "cashfree";

export const ORGANIZER_METHOD_FILTERS: readonly OrganizerMethodFilter[] = Object.freeze([
  "all",
  "manual",
  "cashfree",
]);

export const ORGANIZER_METHOD_FILTER_LABELS: Readonly<Record<OrganizerMethodFilter, string>> =
  Object.freeze({
    all: "All methods",
    manual: "Manual",
    cashfree: "Cashfree",
  });

export function isOrganizerMethodFilter(value: unknown): value is OrganizerMethodFilter {
  return (
    typeof value === "string" && (ORGANIZER_METHOD_FILTERS as readonly string[]).includes(value)
  );
}

export interface OrganizerInboxFacts {
  status: PaymentStatus;
  method?: string | null;
  provider?: string | null;
}

/** True when this payment settles through a hosted gateway (Cashfree). */
export function isOrganizerInboxGateway(facts: { method?: string | null }): boolean {
  return isGatewayPaymentMethod((facts.method ?? null) as PaymentMethod | null);
}

/**
 * The single classification rule for the organizer inbox. Rows, counts and
 * labels all go through this function, so the tab counts can never disagree
 * with the rows they describe.
 */
export function organizerPaymentInboxBucket(facts: OrganizerInboxFacts): OrganizerInboxBucket {
  if (isOrganizerInboxGateway(facts)) {
    switch (facts.status) {
      case "approved":
        return "paid";
      case "rejected":
        return "failed";
      default:
        // `submitted` and `pending_verification` are both "not paid yet" for a
        // gateway payment. Never `needs_reupload`, never manual verification.
        return "awaiting_payment";
    }
  }

  switch (facts.status) {
    case "approved":
      return "paid";
    case "rejected":
      return "failed";
    case "submitted":
      return "needs_reupload";
    default:
      return "manual_verification";
  }
}

/** True when the payment belongs in this organizer view. */
export function organizerInboxViewIncludes(
  view: OrganizerInboxView,
  facts: OrganizerInboxFacts,
): boolean {
  if (view === "all") return true;
  return organizerPaymentInboxBucket(facts) === view;
}

/** True when the payment matches the read-only method filter. */
export function organizerMethodFilterIncludes(
  filter: OrganizerMethodFilter,
  facts: { method?: string | null; provider?: string | null },
): boolean {
  if (filter === "all") return true;
  const gateway = isOrganizerInboxGateway(facts);
  if (filter === "manual") return !gateway;
  return gateway && (facts.provider ?? null) === "cashfree";
}

/** Bucket counts derived from rows — used by tests and client-side checks. */
export function countOrganizerInboxBuckets(
  rows: readonly OrganizerInboxFacts[],
): Readonly<Record<OrganizerInboxView, number>> {
  const counts: Record<OrganizerInboxView, number> = {
    all: rows.length,
    manual_verification: 0,
    awaiting_payment: 0,
    paid: 0,
    failed: 0,
    needs_reupload: 0,
  };
  for (const row of rows) counts[organizerPaymentInboxBucket(row)] += 1;
  return Object.freeze(counts);
}

// ---------------------------------------------------------------------------
// Query scope
// ---------------------------------------------------------------------------

export interface OrganizerInboxScope {
  view: OrganizerInboxView;
  methodFilter: OrganizerMethodFilter;
  /** null = every status (the `all` view). */
  statuses: readonly PaymentStatus[] | null;
  methodScope: OrganizerMethodScope;
  /** Restrict to one provider (only the Cashfree method filter does). */
  provider: string | null;
}

const VIEW_SCOPE: Readonly<
  Record<
    OrganizerInboxView,
    { statuses: readonly PaymentStatus[] | null; methodScope: OrganizerMethodScope }
  >
> = Object.freeze({
  all: { statuses: null, methodScope: "any" },
  manual_verification: {
    statuses: Object.freeze<PaymentStatus[]>(["pending_verification"]),
    methodScope: "manual",
  },
  awaiting_payment: {
    statuses: Object.freeze<PaymentStatus[]>(["submitted", "pending_verification"]),
    methodScope: "gateway",
  },
  paid: { statuses: Object.freeze<PaymentStatus[]>(["approved"]), methodScope: "any" },
  failed: { statuses: Object.freeze<PaymentStatus[]>(["rejected"]), methodScope: "any" },
  needs_reupload: {
    statuses: Object.freeze<PaymentStatus[]>(["submitted"]),
    methodScope: "manual",
  },
});

function combineScopes(
  view: OrganizerMethodScope,
  filter: OrganizerMethodScope,
): OrganizerMethodScope {
  if (view === "none" || filter === "none") return "none";
  if (view === "any") return filter;
  if (filter === "any") return view;
  return view === filter ? view : "none";
}

/**
 * Turns a view plus method filter into a database scope. Used for both the row
 * query and the bucket counts, which is why they cannot drift apart.
 */
export function resolveOrganizerInboxScope(
  view: OrganizerInboxView,
  methodFilter: OrganizerMethodFilter = "all",
): OrganizerInboxScope {
  const base = VIEW_SCOPE[view];
  const filterScope: OrganizerMethodScope =
    methodFilter === "manual" ? "manual" : methodFilter === "cashfree" ? "gateway" : "any";

  return Object.freeze({
    view,
    methodFilter,
    statuses: base.statuses,
    methodScope: combineScopes(base.methodScope, filterScope),
    provider: methodFilter === "cashfree" ? "cashfree" : null,
  });
}

/** Legacy status tab -> organizer view, so existing callers keep working. */
const TAB_VIEW: Readonly<Record<string, OrganizerInboxView>> = Object.freeze({
  pending: "manual_verification",
  approved: "paid",
  rejected: "failed",
  needs_reupload: "needs_reupload",
});

/**
 * Resolves the requested view. `view` wins; otherwise the legacy `tab` is
 * mapped, so `tab: "pending"` still means "manual payments awaiting
 * verification" — it just no longer sweeps gateway rows into manual buckets.
 */
export function resolveOrganizerInboxView(input: {
  view?: unknown;
  tab?: unknown;
}): OrganizerInboxView {
  if (isOrganizerInboxView(input.view)) return input.view;
  if (typeof input.tab === "string" && input.tab in TAB_VIEW) {
    return TAB_VIEW[input.tab] as OrganizerInboxView;
  }
  return "all";
}
