// Phase 3 — query options for the public event registration route.
//
// `retry: false` is deliberate: a missing RPC or a closed event is a definite
// answer, and retrying it only keeps the page on a skeleton.

import { queryOptions } from "@tanstack/react-query";

import {
  getPublicEventContextForForm,
  getPublicEventRegistrationForm,
  getPublicEventRegistrationIndex,
} from "./publicEventRegistration.functions";

export function publicEventRegistrationFormQueryOptions(slug: string) {
  return queryOptions({
    queryKey: ["public-event-registration-form", slug],
    queryFn: () => getPublicEventRegistrationForm({ data: { slug } }),
    staleTime: 30_000,
    retry: false,
  });
}

export function publicEventRegistrationIndexQueryOptions(slug: string) {
  return queryOptions({
    queryKey: ["public-event-registration", slug],
    queryFn: () => getPublicEventRegistrationIndex({ data: { slug } }),
    staleTime: 30_000,
    retry: false,
  });
}

/**
 * Event context for a registration form token. Returns null for standalone
 * tournament forms, so the per-tournament flow is unaffected.
 */
export function publicEventContextForFormQueryOptions(token: string) {
  return queryOptions({
    queryKey: ["public-event-context-for-form", token],
    queryFn: () => getPublicEventContextForForm({ data: { token } }),
    staleTime: 30_000,
    retry: false,
  });
}
