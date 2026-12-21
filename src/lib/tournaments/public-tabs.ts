export const PUBLIC_TOURNAMENT_TABS = ["results", "pairings", "players"] as const;

export type PublicTournamentTab = (typeof PUBLIC_TOURNAMENT_TABS)[number];

const RESULTS_ALIASES = new Set([
  "results",
  "standings",
  "cross-table",
  "crosstable",
  "final-results",
  "final",
  "playoff",
]);

/** Keeps legacy public tab links useful while exposing only three destinations. */
export function normalizePublicTournamentTab(value: unknown): PublicTournamentTab {
  if (value === "pairings" || value === "players") return value;
  if (typeof value === "string" && RESULTS_ALIASES.has(value)) return "results";
  return "results";
}
