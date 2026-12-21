// Pure aggregation for the Event → Players → "All players" view.
//
// The event pool is derived, never stored: it is the union of
//   (a) tournament_players rows in this event's sections, and
//   (b) event-level parent registrations (tournament_id NULL) that belong to
//       this event.
// Rows are keyed by the shared `players.id` identity, so one person entered in
// two sections is counted once in the event total. Registrations without a
// player record yet (pending submissions) are keyed by their registration id
// and remain unassigned until approval creates the player.

import { toCsv } from "@/lib/export/csv";

export interface PoolEnrollment {
  enrollment_id: string;
  tournament_id: string;
  player_id: string;
  name: string;
  rating: number | null;
  federation: string | null;
  external_id: string | null;
  avatar_slug: string | null;
  registration_number: string | null;
}

export interface PoolEventRegistration {
  registration_id: string;
  player_id: string | null;
  full_name: string;
  rating: number | null;
  federation: string | null;
  registration_number: string | null;
  status: string;
  avatar_slug?: string | null;
  external_id?: string | null;
}

export interface PoolAssignment {
  tournament_id: string;
  enrollment_id: string;
}

export interface EventPoolPlayer {
  key: string;
  player_id: string | null;
  registration_id: string | null;
  name: string;
  rating: number | null;
  federation: string | null;
  external_id: string | null;
  avatar_slug: string | null;
  registration_number: string | null;
  registration_status: string | null;
  assignments: PoolAssignment[];
}

export function buildEventPlayerPool(
  enrollments: readonly PoolEnrollment[],
  eventRegistrations: readonly PoolEventRegistration[],
  sectionIds: readonly string[],
): EventPoolPlayer[] {
  const allowed = new Set(sectionIds);
  const byKey = new Map<string, EventPoolPlayer>();

  for (const e of enrollments) {
    if (!allowed.has(e.tournament_id)) continue;
    const existing = byKey.get(e.player_id);
    if (existing) {
      if (!existing.assignments.some((a) => a.tournament_id === e.tournament_id)) {
        existing.assignments.push({
          tournament_id: e.tournament_id,
          enrollment_id: e.enrollment_id,
        });
      }
      existing.registration_number ??= e.registration_number;
      continue;
    }
    byKey.set(e.player_id, {
      key: e.player_id,
      player_id: e.player_id,
      registration_id: null,
      name: e.name,
      rating: e.rating,
      federation: e.federation,
      external_id: e.external_id,
      avatar_slug: e.avatar_slug,
      registration_number: e.registration_number,
      registration_status: null,
      assignments: [{ tournament_id: e.tournament_id, enrollment_id: e.enrollment_id }],
    });
  }

  for (const r of eventRegistrations) {
    const key = r.player_id ?? `reg:${r.registration_id}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.registration_id ??= r.registration_id;
      existing.registration_status ??= r.status;
      existing.registration_number ??= r.registration_number;
      continue;
    }
    byKey.set(key, {
      key,
      player_id: r.player_id,
      registration_id: r.registration_id,
      name: r.full_name,
      rating: r.rating,
      federation: r.federation,
      external_id: r.external_id ?? null,
      avatar_slug: r.avatar_slug ?? null,
      registration_number: r.registration_number,
      registration_status: r.status,
      assignments: [],
    });
  }

  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface EventPoolCounts {
  total: number;
  unassigned: number;
  perSection: Record<string, number>;
}

export function eventPoolCounts(
  pool: readonly EventPoolPlayer[],
  sectionIds: readonly string[],
): EventPoolCounts {
  const perSection: Record<string, number> = Object.fromEntries(sectionIds.map((id) => [id, 0]));
  let unassigned = 0;
  for (const p of pool) {
    if (p.assignments.length === 0) unassigned += 1;
    for (const a of p.assignments) {
      if (a.tournament_id in perSection) perSection[a.tournament_id]! += 1;
    }
  }
  return { total: pool.length, unassigned, perSection };
}

export type PoolFilter = "all" | "unassigned" | string;

export function filterEventPool(
  pool: readonly EventPoolPlayer[],
  query: string,
  filter: PoolFilter,
): EventPoolPlayer[] {
  const q = query.trim().toLowerCase();
  return pool.filter((p) => {
    if (filter === "unassigned" && p.assignments.length > 0) return false;
    if (
      filter !== "all" &&
      filter !== "unassigned" &&
      !p.assignments.some((a) => a.tournament_id === filter)
    )
      return false;
    if (!q) return true;
    return [p.name, p.registration_number, p.external_id, p.federation].some((f) =>
      (f ?? "").toLowerCase().includes(q),
    );
  });
}

/** Players who can be assigned to `target`: have a player record, not already there. */
export function assignablePlayerIds(
  pool: readonly EventPoolPlayer[],
  selectedKeys: readonly string[],
  target: string,
): { ids: string[]; skippedNoRecord: number; skippedAlready: number } {
  const keys = new Set(selectedKeys);
  const ids: string[] = [];
  let skippedNoRecord = 0;
  let skippedAlready = 0;
  for (const p of pool) {
    if (!keys.has(p.key)) continue;
    if (!p.player_id) skippedNoRecord += 1;
    else if (p.assignments.some((a) => a.tournament_id === target)) skippedAlready += 1;
    else ids.push(p.player_id);
  }
  return { ids, skippedNoRecord, skippedAlready };
}

export type MoveDecision =
  | { ok: true }
  | {
      ok: false;
      reason: "same_section" | "foreign_section" | "already_in_target" | "has_pairings";
    };

/** Server-side guard for a move; pure so the rules are testable. */
export function decideMove(input: {
  fromTournamentId: string;
  toTournamentId: string;
  eventSectionIds: readonly string[];
  targetAlreadyEnrolled: boolean;
  sourcePairingCount: number;
}): MoveDecision {
  if (input.fromTournamentId === input.toTournamentId) return { ok: false, reason: "same_section" };
  const allowed = new Set(input.eventSectionIds);
  if (!allowed.has(input.fromTournamentId) || !allowed.has(input.toTournamentId))
    return { ok: false, reason: "foreign_section" };
  if (input.targetAlreadyEnrolled) return { ok: false, reason: "already_in_target" };
  if (input.sourcePairingCount > 0) return { ok: false, reason: "has_pairings" };
  return { ok: true };
}

export const MOVE_REASON_MESSAGES: Record<Exclude<MoveDecision, { ok: true }>["reason"], string> = {
  same_section: "The player is already in that tournament.",
  foreign_section: "Both tournaments must belong to this event.",
  already_in_target: "The player is already entered in the destination tournament.",
  has_pairings:
    "This player has already been paired in a round of their current tournament. Withdraw them there instead, then add them to the other tournament, so results stay intact.",
};

const EVENT_POOL_CSV_HEADERS = [
  "name",
  "rating",
  "federation",
  "external_id",
  "registration_number",
  "status",
  "tournaments",
] as const;

/**
 * CSV for a selected slice of the event pool. Section names come from the
 * caller so the file reads like the screen, and every cell goes through the
 * shared escaper so a name containing a comma cannot split the row.
 */
export function exportEventPoolCsv(
  rows: readonly EventPoolPlayer[],
  sectionName: (tournamentId: string) => string,
): string {
  return toCsv(
    EVENT_POOL_CSV_HEADERS,
    rows.map((p) => [
      p.name,
      p.rating ?? "",
      p.federation ?? "",
      p.external_id ?? "",
      p.registration_number ?? "",
      p.registration_status ?? "",
      p.assignments.map((a) => sectionName(a.tournament_id)).join("; "),
    ]),
  );
}
