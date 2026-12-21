export const ROSTER_SORT_OPTIONS = [
  { value: "seed", label: "Seed" },
  { value: "name", label: "Player name" },
  { value: "registration", label: "Registration number" },
  { value: "rating", label: "Rating" },
  { value: "status", label: "Status" },
] as const;

export type RosterSort = (typeof ROSTER_SORT_OPTIONS)[number]["value"];

interface SortablePlayer {
  player_id: string;
  seed: number | null;
  registration_number: string | null;
  is_active: boolean;
  player: { name: string; rating: number | null };
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Display ordering only; missing values stay last in either direction. */
export function sortRoster<T extends SortablePlayer>(
  rows: readonly T[],
  sort: RosterSort,
  direction: "asc" | "desc",
  isReady: (playerId: string) => boolean,
): T[] {
  const value = (row: T): string | number | null => {
    switch (sort) {
      case "seed":
        return row.seed;
      case "name":
        return row.player.name;
      case "registration":
        return row.registration_number || null;
      case "rating":
        return row.player.rating;
      case "status":
        return !row.is_active ? 2 : isReady(row.player_id) ? 0 : 1;
    }
  };
  return [...rows].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    if (left === null || right === null) {
      return left === right ? 0 : left === null ? 1 : -1;
    }
    const comparison =
      typeof left === "number" && typeof right === "number"
        ? left - right
        : collator.compare(String(left), String(right));
    return direction === "asc" ? comparison : -comparison;
  });
}
