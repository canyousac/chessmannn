// Organizer payment inbox search (regression fix).
//
// PostgREST cannot mix root-table and embedded-table columns inside a single
// `or=` group: a condition such as `registrations.full_name.ilike.*` on a
// `registration_payments` query is rejected (the whole page load fails with
// "failed to parse logic tree"), which is why any search term turned the
// payments list into an error state.
//
// The search is therefore resolved in two scoped steps that keep RLS and the
// organization scope intact:
//   1. find the registrations of THIS tournament matching the term
//   2. filter payments by `utr` OR those registration ids
//
// No payment rule lives here: statuses, methods and buckets stay in
// `paymentInboxScope` / `@/lib/payment`.

import type { PostgrestFilterBuilder } from "@supabase/postgrest-js";
import type { SupabaseClient } from "@supabase/supabase-js";

import { verificationSearchPattern } from "@/lib/payment";

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyBuilder = PostgrestFilterBuilder<any, any, any, any, any>;

/** Upper bound on matched registrations folded into the payment filter. */
export const PAYMENT_SEARCH_REGISTRATION_LIMIT = 500;

/** A `registration_id` that cannot exist, so "no match" stays an empty page. */
const NO_MATCH_ID = "00000000-0000-0000-0000-000000000000";

/**
 * Registration columns searched by the organizer payment toolbar, mirroring the
 * placeholder ("registration number, name, phone or UTR"). Nullable columns are
 * safe: `ilike` on NULL simply does not match.
 */
export function registrationSearchConditions(pattern: string): string {
  return [
    `registration_number.ilike.${pattern}`,
    `full_name.ilike.${pattern}`,
    `phone.ilike.${pattern}`,
  ].join(",");
}

/** The root-table filter group for a payment search. */
export function paymentSearchConditions(
  pattern: string,
  registrationIds: readonly string[],
): string {
  const ids = registrationIds.length > 0 ? registrationIds : [NO_MATCH_ID];
  return `utr.ilike.${pattern},registration_id.in.(${ids.join(",")})`;
}

/**
 * Finds the registrations of one tournament matching a search term. Runs
 * through the caller's RLS-scoped client, so an organizer can never widen the
 * search beyond the tournaments they may already read.
 */
export async function findMatchingRegistrationIds(
  supabase: SupabaseClient,
  tournamentId: string,
  pattern: string,
): Promise<string[]> {
  const { data, error } = await supabase
    .from("registrations")
    .select("id")
    .eq("tournament_id", tournamentId)
    .or(registrationSearchConditions(pattern))
    .limit(PAYMENT_SEARCH_REGISTRATION_LIMIT);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string }[]).map((row) => row.id);
}

/**
 * Applies the organizer search to a `registration_payments` query. An empty or
 * whitespace-only term leaves the query untouched (normal, unfiltered list).
 *
 * The builder is returned wrapped in an object because a PostgREST builder is
 * itself thenable: returning it bare from an async function would execute the
 * query at the `await`.
 */
export async function applyPaymentInboxSearch<B extends AnyBuilder>(
  supabase: SupabaseClient,
  builder: B,
  tournamentId: string,
  term: string,
): Promise<{ builder: B }> {
  if (term.trim() === "") return { builder };
  const pattern = verificationSearchPattern(term);
  const registrationIds = await findMatchingRegistrationIds(supabase, tournamentId, pattern);
  return { builder: builder.or(paymentSearchConditions(pattern, registrationIds)) as B };
}
