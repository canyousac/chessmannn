/**
 * Short-lived per-user cache for the *authorization context* reads.
 *
 * Request amplification: every organizer server function runs
 * identity -> academy membership -> organization -> the actual query. The
 * identity step is already collapsed in `auth-middleware.ts`; the membership
 * and organization steps were still one extra database round trip *each*, per
 * server function, so a screen that fires five queries paid five membership
 * lookups and five organization lookups on top of its real work.
 *
 * These two reads answer the same question for the same user, change rarely
 * (role / membership administration), and are cheap to re-verify. Keeping them
 * for a few seconds collapses the burst a single screen makes into one lookup.
 *
 * This does NOT weaken authorization:
 *  - the decision itself is still evaluated on every call,
 *  - every data query still runs through RLS with the caller's own token,
 *  - the window is deliberately tiny, and role changes call `invalidate...`
 *    so they take effect immediately for the affected user.
 */

const TTL_MS = 10_000;
const MAX_ENTRIES = 500;

interface Entry<T> {
  at: number;
  value: T;
}

const stores = new Map<string, Map<string, Entry<unknown>>>();

function storeFor(namespace: string): Map<string, Entry<unknown>> {
  let store = stores.get(namespace);
  if (!store) {
    store = new Map();
    stores.set(namespace, store);
  }
  return store;
}

/**
 * Resolves `load()` at most once per user per TTL window. Rejections are never
 * cached, so a transient failure does not stick.
 */
export async function cachedForUser<T>(
  namespace: string,
  userId: string,
  load: () => Promise<T>,
): Promise<T> {
  const store = storeFor(namespace);
  const now = Date.now();
  const hit = store.get(userId);
  if (hit && now - hit.at < TTL_MS) return hit.value as T;

  const value = await load();
  if (store.size >= MAX_ENTRIES) store.clear();
  store.set(userId, { at: now, value });
  return value;
}

/** Drops every cached authorization read for one user (role/membership writes). */
export function invalidateAuthorizationCache(userId: string): void {
  for (const store of stores.values()) store.delete(userId);
}

/** Drops the whole cache (bulk membership administration). */
export function clearAuthorizationCache(): void {
  for (const store of stores.values()) store.clear();
}
