// Phase 7.5 — applying the organizer inbox scope to a database query.
//
// No domain rule lives here: the (view, method filter) -> (statuses, method
// scope) mapping is `resolveOrganizerInboxScope` in `src/lib/payment`. This
// module only translates that scope into PostgREST filters, and it is used for
// BOTH the row page and the bucket counts, so a count can never describe a
// different set of rows than the table shows.
//
// Kept out of `paymentVerification.functions.ts` because a file declaring
// server functions must stay a thin wrapper.

import type { PostgrestFilterBuilder } from "@supabase/postgrest-js";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  ORGANIZER_INBOX_BUCKETS,
  resolveOrganizerInboxScope,
  type OrganizerInboxScope,
  type OrganizerInboxView,
  type OrganizerMethodFilter,
} from "@/lib/payment";

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyBuilder = PostgrestFilterBuilder<any, any, any, any, any>;

/** Rows whose method is a hosted gateway. */
const GATEWAY_METHOD = "gateway";

/**
 * Applies the resolved scope (statuses + method scope + provider) to a query.
 * `methodScope: "none"` is an impossible combination (e.g. the Cashfree filter
 * inside the manual-only "Needs re-upload" view) and is expressed as a filter
 * that matches nothing rather than by silently widening the query.
 */
export function applyOrganizerInboxScope<B extends AnyBuilder>(
  builder: B,
  scope: OrganizerInboxScope,
): B {
  let next = builder;
  if (scope.statuses !== null) {
    next = next.in("status", scope.statuses as string[]) as B;
  }
  switch (scope.methodScope) {
    case "manual":
      // Manual rows either predate the method column (null) or name a manual
      // method. Never `gateway`.
      next = next.or(`method.is.null,method.neq.${GATEWAY_METHOD}`) as B;
      break;
    case "gateway":
      next = next.eq("method", GATEWAY_METHOD) as B;
      break;
    case "none":
      // Phase 7.5.1 — `method` is a NOT NULL enum, so `method is null` matches
      // nothing while staying a valid filter. A sentinel literal such as
      // `method.eq.__none__` is rejected by Postgres (22P02: invalid input
      // value for enum payment_method) and failed the whole inbox load.
      next = next.is("method", null) as B;
      break;

      break;
    case "any":
    default:
      break;
  }
  if (scope.provider !== null) {
    next = next.eq("provider", scope.provider) as B;
  }
  return next;
}

export interface OrganizerInboxCounts {
  /** Legacy keys, preserved for existing callers. */
  pending: number;
  approved: number;
  rejected: number;
  needs_reupload: number;
  total: number;
  /** Phase 7.5 organizer buckets. */
  all: number;
  manual_verification: number;
  awaiting_payment: number;
  paid: number;
  failed: number;
}

export const EMPTY_ORGANIZER_INBOX_COUNTS: OrganizerInboxCounts = Object.freeze({
  pending: 0,
  approved: 0,
  rejected: 0,
  needs_reupload: 0,
  total: 0,
  all: 0,
  manual_verification: 0,
  awaiting_payment: 0,
  paid: 0,
  failed: 0,
});

async function countForView(
  supabase: SupabaseClient,
  tournamentId: string,
  view: OrganizerInboxView,
  methodFilter: OrganizerMethodFilter,
): Promise<number> {
  const base = supabase
    .from("registration_payments")
    .select("id", { count: "exact", head: true })
    .eq("tournament_id", tournamentId) as unknown as AnyBuilder;
  const { count, error } = await applyOrganizerInboxScope(
    base,
    resolveOrganizerInboxScope(view, methodFilter),
  );
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * Bucket counts for the inbox chips. Derived from the same scope helper as the
 * rows, so "Awaiting payment: 3" always means the three rows that view shows.
 * The method filter is honoured; free-text/date filters intentionally are not,
 * matching the previous tournament-wide count behaviour.
 */
export async function loadOrganizerInboxCounts(
  supabase: SupabaseClient,
  tournamentId: string,
  methodFilter: OrganizerMethodFilter = "all",
): Promise<OrganizerInboxCounts> {
  const [all, ...buckets] = await Promise.all([
    countForView(supabase, tournamentId, "all", methodFilter),
    ...ORGANIZER_INBOX_BUCKETS.map((view) =>
      countForView(supabase, tournamentId, view, methodFilter),
    ),
  ]);

  const byBucket = Object.fromEntries(
    ORGANIZER_INBOX_BUCKETS.map((view, index) => [view, buckets[index] ?? 0]),
  ) as Record<(typeof ORGANIZER_INBOX_BUCKETS)[number], number>;

  return {
    all: all ?? 0,
    total: all ?? 0,
    manual_verification: byBucket.manual_verification,
    awaiting_payment: byBucket.awaiting_payment,
    paid: byBucket.paid,
    failed: byBucket.failed,
    needs_reupload: byBucket.needs_reupload,
    // Legacy aliases keep their organizer meaning: `pending` is the manual
    // verification queue, which is what the existing badge shows.
    pending: byBucket.manual_verification,
    approved: byBucket.paid,
    rejected: byBucket.failed,
  };
}
