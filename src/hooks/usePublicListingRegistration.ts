import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import {
  getPublicListingRegistration,
  type PublicListingRegistration,
} from "@/services/registration/publicListingRegistration.functions";

/** Resolves whether the existing public registration flow is actually open. */
export function usePublicListingRegistration(listingType: "event" | "tournament", slug: string) {
  const fetchRegistration = useServerFn(getPublicListingRegistration);
  return useQuery<PublicListingRegistration>({
    queryKey: ["public-listing-registration", listingType, slug],
    queryFn: () => fetchRegistration({ data: { listing_type: listingType, slug } }),
    staleTime: 30_000,
    retry: false,
  });
}
