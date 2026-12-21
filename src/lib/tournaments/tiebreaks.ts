/**
 * Tiebreak configuration model.
 *
 * An empty `tiebreak_order` means "no explicit organizer selection" and is
 * resolved to every tiebreak that is *applicable to the tournament format*.
 * A non-empty list is an explicit configuration and is used verbatim, in the
 * organizer's order, with nothing appended.
 *
 * This module only decides WHICH tiebreaks apply. The tiebreak algorithms
 * themselves live in `@/services/tiebreaks` and are untouched.
 */

export type TiebreakPairingSystem = "dutch_swiss" | "round_robin" | "manual";

/**
 * Swiss and manual pairings: opponents differ per player, so opponent-strength
 * tiebreaks (Buchholz family) are meaningful.
 */
const SWISS_APPLICABLE = [
  "buchholz_cut1",
  "buchholz",
  "sonneborn_berger",
  "cumulative",
  "direct_encounter",
  "wins",
  "black_games",
] as const;

/**
 * Round robin: everyone meets everyone, so Buchholz-style opponent sums carry
 * no information and are not applicable.
 */
const ROUND_ROBIN_APPLICABLE = [
  "direct_encounter",
  "sonneborn_berger",
  "wins",
  "black_games",
] as const;

export const APPLICABLE_TIEBREAKS: Record<TiebreakPairingSystem, readonly string[]> = {
  dutch_swiss: SWISS_APPLICABLE,
  manual: SWISS_APPLICABLE,
  round_robin: ROUND_ROBIN_APPLICABLE,
};

/** True when the organizer never configured an explicit tiebreak list. */
export function usesAllApplicableTiebreaks(configured: readonly string[] | null | undefined) {
  return !configured || configured.length === 0;
}

/**
 * The tiebreak order a tournament actually ranks by.
 * No explicit selection -> all applicable for the format.
 * Explicit selection -> exactly that list, in that order.
 */
export function resolveTiebreakOrder(
  configured: readonly string[] | null | undefined,
  pairingSystem?: string | null,
): string[] {
  if (!usesAllApplicableTiebreaks(configured)) return [...configured!];
  const key = (pairingSystem ?? "dutch_swiss") as TiebreakPairingSystem;
  return [...(APPLICABLE_TIEBREAKS[key] ?? APPLICABLE_TIEBREAKS.dutch_swiss)];
}
