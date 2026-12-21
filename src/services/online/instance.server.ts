// Online Tournaments, Phase 6 — which server instance handled a request.
//
// A serverless function is not one long-lived process: the platform starts,
// stops and duplicates instances freely, and consecutive moves from the same
// player routinely land on different ones. That is the whole explanation for
// most permission-cache misses, so the game screen must be able to SEE it
// instead of inferring it.
//
// This identifier is random, per-process and meaningless outside a diagnostics
// panel: it names no user, no game and no machine.

let id: string | null = null;
let served = 0;

/** A short, random id for this server instance. Stable for its lifetime. */
export function instanceId(): string {
  id ??= Math.random().toString(36).slice(2, 8);
  return id;
}

/** How many requests this instance has handled, including the current one. */
export function nextRequestOrdinal(): number {
  served += 1;
  return served;
}
