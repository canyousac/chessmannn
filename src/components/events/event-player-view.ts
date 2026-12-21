import { filterEventPool, type EventPoolPlayer } from "@/lib/events/event-player-pool";

export function isAwaitingApproval(player: EventPoolPlayer): boolean {
  return player.registration_status === "pending";
}
export function isUnassignedPlayer(player: EventPoolPlayer): boolean {
  return player.assignments.length === 0 && !isAwaitingApproval(player);
}
/** Display-only filtering and sorting; the authoritative pool is never changed. */
export function eventPlayerView(
  pool: readonly EventPoolPlayer[],
  query: string,
  filter: string,
  sort: "name" | "rating",
  direction: 1 | -1,
): EventPoolPlayer[] {
  return filterEventPool(pool, query, filter === "awaiting" ? "all" : filter)
    .filter((p) =>
      filter === "awaiting"
        ? isAwaitingApproval(p)
        : filter === "unassigned"
          ? isUnassignedPlayer(p)
          : true,
    )
    .sort(
      (a, b) =>
        (sort === "rating" ? (a.rating ?? 0) - (b.rating ?? 0) : a.name.localeCompare(b.name)) *
        direction,
    );
}
