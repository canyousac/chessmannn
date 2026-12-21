// Phase 4.3 — query options for the registrant-facing public status.
//
// Shared by the public registration flow (to detect confirmation and redirect)
// and any other public surface. The server function stays the single source of
// truth; this only wraps it for TanStack Query.

import { queryOptions } from "@tanstack/react-query";

import { getPublicRegistrationStatus } from "./registrationConfirmation.functions";

export function publicRegistrationStatusQueryOptions(
  token: string | null,
  options?: { refetchInterval?: number | false },
) {
  return queryOptions({
    queryKey: ["public-registration-status", token],
    queryFn: () => getPublicRegistrationStatus({ data: { token: token! } }),
    enabled: token !== null,
    staleTime: 0,
    retry: false,
    refetchInterval: options?.refetchInterval ?? false,
    refetchOnWindowFocus: true,
  });
}
