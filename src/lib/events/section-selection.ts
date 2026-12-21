// Pure selection logic for the event-level player workspace.
//
// The event page manages players *through* its sections, so the selected
// section must always be one that belongs to this event. That guarantee is
// enforced here (client) and by the existing per-tournament server functions
// (organization scoped), so a foreign tournament id can never be managed.

export interface SelectableSection {
  id: string;
  name: string;
  player_count: number;
}

/**
 * Resolves the section the workspace should manage.
 * Returns `null` when the event has no sections, and falls back to the first
 * section whenever the requested id is not part of this event (stale state,
 * detached section, or a tampered deep link).
 */
export function resolveSelectedSection<T extends SelectableSection>(
  sections: readonly T[],
  requestedId: string | null | undefined,
): T | null {
  if (sections.length === 0) return null;
  const match = requestedId ? sections.find((s) => s.id === requestedId) : undefined;
  return match ?? sections[0]!;
}

/** `"Blitz Open · 3 players"` — the unambiguous "what am I managing" label. */
export function sectionPlayersLabel(name: string, count: number): string {
  return `${name} · ${count} player${count === 1 ? "" : "s"}`;
}
