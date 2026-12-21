// Query options for the public registration landing page branding.

import { queryOptions } from "@tanstack/react-query";

import { getPublicFormBranding } from "./publicFormBranding.functions";

export function publicFormBrandingQueryOptions(token: string) {
  return queryOptions({
    queryKey: ["public-form-branding", token],
    queryFn: () => getPublicFormBranding({ data: { token } }),
    staleTime: 60_000,
    retry: false,
  });
}
