// Tournaments that currently belong to one event.
//
// Shared by the organizer's Event tournament selection panel and by the screen
// that decides whether that panel should exist at all: an event with zero
// tournaments must show no selection configuration, and neither may flash an
// empty state while the list is still loading.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { listTournaments } from "@/services/tournament/tournaments.functions";

export function useEventTournaments(eventId: string) {
  const tournaments = useServerFn(listTournaments);
  const query = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => tournaments({ data: undefined }),
  });

  return {
    tournaments: (query.data ?? []).filter((row) => row.event_id === eventId),
    isLoading: query.isPending,
    error: query.error,
  };
}
