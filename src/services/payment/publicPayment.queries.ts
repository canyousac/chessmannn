// Phase 3.1 — query options for the public payment step.

import { queryOptions } from "@tanstack/react-query";

import { getPublicPaymentContext } from "./publicPayment.functions";

export function publicPaymentQueryOptions(
  registrationToken: string | null,
  options: { refetchInterval?: number } = {},
) {
  return queryOptions({
    queryKey: ["public-payment", registrationToken],
    queryFn: () => getPublicPaymentContext({ data: { registrationToken: registrationToken! } }),
    enabled: registrationToken !== null,
    staleTime: 30_000,
    // Phase 6.5 P2 #1 — the organizer can switch the tournament payment method
    // while a participant sits on the payment step. Revalidating on mount and
    // on window focus keeps the rendered method fresh without extra polling;
    // the server remains the only source of truth for the resolved method.
    refetchOnMount: "always" as const,
    refetchOnWindowFocus: true,
    retry: false,
    ...(options.refetchInterval !== undefined ? { refetchInterval: options.refetchInterval } : {}),
  });
}
