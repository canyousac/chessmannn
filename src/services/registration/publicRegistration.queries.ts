// Phase 2.4 — query options for the public registration route.

import { queryOptions } from "@tanstack/react-query";

import { getPublicRegistrationForm } from "./publicRegistration.functions";

export function publicRegistrationQueryOptions(token: string) {
  return queryOptions({
    queryKey: ["public-registration", token],
    queryFn: () => getPublicRegistrationForm({ data: { token } }),
    staleTime: 30_000,
    retry: false,
  });
}
