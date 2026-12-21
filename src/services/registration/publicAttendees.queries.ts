import { queryOptions } from "@tanstack/react-query";
import { getPublicAttendees } from "./publicAttendees.functions";

export function publicAttendeesQueryOptions(token: string) {
  return queryOptions({
    queryKey: ["public-attendees", token],
    queryFn: () => getPublicAttendees({ data: { token } }),
    enabled: Boolean(token),
    staleTime: 0,
    retry: false,
  });
}
