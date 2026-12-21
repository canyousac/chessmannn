/**
 * Pure logic for "Add from club" tournament enrollment. No I/O: the club is a
 * read-only source of players, so nothing here mutates club membership or
 * player profiles.
 */

/** Player projection used by the Add-from-club picker. */
export interface ClubCandidate {
  id: string;
  name: string;
  rating: number;
  federation: string | null;
  phone: string | null;
  external_id: string | null;
}

const norm = (v: string) => v.trim().toLowerCase();

/**
 * Search inside the already-loaded club members. Matches the fields the
 * Tournament Players table already exposes: name, registration number, player
 * id (external id), federation and phone.
 */
export function filterClubCandidates(
  candidates: readonly ClubCandidate[],
  query: string,
  registrationNumbers: ReadonlyMap<string, string | null> = new Map(),
): ClubCandidate[] {
  const term = norm(query);
  if (term === "") return [...candidates];
  return candidates.filter((c) => {
    const haystack = [
      c.name,
      c.federation ?? "",
      c.phone ?? "",
      c.external_id ?? "",
      registrationNumbers.get(c.id) ?? "",
    ];
    return haystack.some((value) => norm(value).includes(term));
  });
}

/** Rows an organizer may still tick: club members not yet on the roster. */
export function selectableCandidates(
  candidates: readonly ClubCandidate[],
  enrolledIds: ReadonlySet<string>,
): ClubCandidate[] {
  return candidates.filter((c) => !enrolledIds.has(c.id));
}

/** Add every visible candidate to the selection. */
export function selectAllCandidates(
  selected: ReadonlySet<string>,
  visible: readonly ClubCandidate[],
): Set<string> {
  const next = new Set(selected);
  for (const c of visible) next.add(c.id);
  return next;
}

/**
 * Drops ids that are no longer available (player removed from the club or no
 * longer visible to the organizer) right before enrollment. Order preserving.
 */
export function retainAvailableIds(
  selectedIds: readonly string[],
  availableIds: ReadonlySet<string>,
): string[] {
  return selectedIds.filter((id) => availableIds.has(id));
}
