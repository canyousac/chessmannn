/** Player-facing entry URL for an online tournament. Slug-based, never an id. */
export function playerTournamentPath(slug: string): string {
  return `/tournaments/${encodeURIComponent(slug)}/play`;
}
