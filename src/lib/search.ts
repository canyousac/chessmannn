/**
 * Shared search helpers for list filtering.
 *
 * `toIlikeTerm` prepares a user-typed search string for a PostgREST
 * `.or("col.ilike.%term%,...")` filter: characters that are structural in
 * `.or()` filters or act as ILIKE wildcards are stripped so user input can
 * never break the query or widen it beyond a literal substring match.
 *
 * `includesTerm` is the client-side mirror used for presentation filtering
 * (e.g. event rows, whose grouping must stay intact while searching).
 */

export function toIlikeTerm(search: string | null | undefined): string | null {
  const term = (search ?? "").trim().replace(/[%_",().\\]/g, "");
  return term.length > 0 ? term : null;
}

export function includesTerm(value: string | null | undefined, term: string): boolean {
  return (value ?? "").toLowerCase().includes(term);
}
