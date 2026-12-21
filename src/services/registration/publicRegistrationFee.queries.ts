// Query options for the authoritative public entry fee of a registration form.

import { queryOptions } from "@tanstack/react-query";

import { getPublicRegistrationFee } from "./publicRegistrationFee.functions";

export function publicRegistrationFeeQueryOptions(token: string) {
  return queryOptions({
    queryKey: ["public-registration-fee", token],
    queryFn: () => getPublicRegistrationFee({ data: { token } }),
    staleTime: 30_000,
    retry: false,
  });
}
