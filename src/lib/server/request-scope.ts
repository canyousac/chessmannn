/**
 * Request-scoped memoization.
 *
 * A server function request builds exactly one Supabase client (in
 * `requireSupabaseAuth`), so that client object is a safe identity for "this
 * request". Helpers such as the organization / academy membership lookup are
 * called by both the operation guard and the handler itself, which used to
 * cost two identical round trips per request. Memoizing against the client
 * collapses them without caching anything across requests — the next request
 * gets a new client and therefore a fresh read.
 */
const scopes = new WeakMap<object, Map<string, Promise<unknown>>>();

export function memoizePerRequest<T>(
  scope: object,
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  let bucket = scopes.get(scope);
  if (!bucket) {
    bucket = new Map();
    scopes.set(scope, bucket);
  }
  const existing = bucket.get(key);
  if (existing) return existing as Promise<T>;
  const promise = load().catch((error: unknown) => {
    bucket?.delete(key);
    throw error;
  });
  bucket.set(key, promise);
  return promise;
}
