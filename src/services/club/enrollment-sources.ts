/**
 * Pure business logic for reusable Clubs and multi-source tournament
 * enrollment. No I/O — every function here is deterministic and unit tested.
 */
import type { EnrollmentFilters, PlayerSummary } from "./clubs.types";

/** Unique player ids, order-preserving. Used to merge multiple sources. */
export function mergePlayerIds(...groups: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const group of groups) {
    for (const id of group) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Unique players by id, order-preserving (first occurrence wins). */
export function dedupePlayers(players: readonly PlayerSummary[]): PlayerSummary[] {
  const seen = new Set<string>();
  const out: PlayerSummary[] = [];
  for (const p of players) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

export interface EnrollmentPlan {
  /** Ids that will actually be inserted. */
  toEnroll: string[];
  /** Selected ids that are already enrolled (skipped, never duplicated). */
  alreadyEnrolled: string[];
}

/**
 * Resolves the set of ids to send to `enrollPlayers`. Duplicate ids inside the
 * selection are merged and anything already on the roster is skipped, so the
 * same list can be applied repeatedly without creating duplicate enrollments.
 */
export function planEnrollment(
  selectedIds: readonly string[],
  enrolledIds: ReadonlySet<string>,
): EnrollmentPlan {
  const merged = mergePlayerIds(selectedIds);
  const toEnroll: string[] = [];
  const alreadyEnrolled: string[] = [];
  for (const id of merged) {
    if (enrolledIds.has(id)) alreadyEnrolled.push(id);
    else toEnroll.push(id);
  }
  return { toEnroll, alreadyEnrolled };
}

/** Membership diff for "bulk replace members". */
export function diffMembership(
  current: readonly string[],
  next: readonly string[],
): { added: string[]; removed: string[]; unchanged: string[] } {
  const currentSet = new Set(current);
  const nextSet = new Set(next);
  const added = mergePlayerIds(next).filter((id) => !currentSet.has(id));
  const removed = mergePlayerIds(current).filter((id) => !nextSet.has(id));
  const unchanged = mergePlayerIds(current).filter((id) => nextSet.has(id));
  return { added, removed, unchanged };
}

const norm = (v: string) => v.trim().toLowerCase();

/**
 * Client-side mirror of the server-side filter used by `searchPlayersPage`.
 * Applied to an already-loaded page of candidates (e.g. players imported from a
 * list or a previous tournament) so behaviour stays identical on both sides.
 */
export function filterPlayers(
  players: readonly PlayerSummary[],
  filters: EnrollmentFilters,
  enrolledIds: ReadonlySet<string> = new Set(),
): PlayerSummary[] {
  const term = filters.search ? norm(filters.search) : "";
  const federation = filters.federation ? norm(filters.federation) : "";
  return players.filter((p) => {
    if (term && !norm(p.name).includes(term)) return false;
    if (filters.clubId && p.club_id !== filters.clubId) return false;
    if (federation && !norm(p.federation ?? "").includes(federation)) return false;
    if (filters.ratingMin != null && p.rating < filters.ratingMin) return false;
    if (filters.ratingMax != null && p.rating > filters.ratingMax) return false;
    if (filters.playerType && p.player_type !== filters.playerType) return false;
    const mode = filters.enrollment ?? "all";
    if (mode === "enrolled" && !enrolledIds.has(p.id)) return false;
    if (mode === "not_enrolled" && enrolledIds.has(p.id)) return false;
    return true;
  });
}

/** Deterministic display order: rating desc, then name asc, then id. */
export function sortPlayers(players: readonly PlayerSummary[]): PlayerSummary[] {
  return [...players].sort(
    (a, b) => b.rating - a.rating || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}

/** Toggle helper used by the checkbox selection UIs. */
export function toggleSelection(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function selectAllVisible(
  selected: ReadonlySet<string>,
  visible: readonly PlayerSummary[],
): Set<string> {
  const next = new Set(selected);
  for (const p of visible) next.add(p.id);
  return next;
}

export function clearVisible(
  selected: ReadonlySet<string>,
  visible: readonly PlayerSummary[],
): Set<string> {
  const next = new Set(selected);
  for (const p of visible) next.delete(p.id);
  return next;
}

/** Name used when duplicating a list, avoiding collisions with existing names. */
export function duplicateName(original: string, existing: readonly string[]): string {
  const taken = new Set(existing.map(norm));
  const base = `${original} (copy)`;
  if (!taken.has(norm(base))) return base;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${original} (copy ${i})`;
    if (!taken.has(norm(candidate))) return candidate;
  }
  return `${original} (copy ${Date.now()})`;
}
