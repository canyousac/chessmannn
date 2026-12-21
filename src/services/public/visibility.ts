/**
 * Shared public visibility state for shareable event and tournament URLs.
 *
 * Anonymous RLS cannot distinguish "offline" from "missing" — both read back
 * as zero rows. Migration 20260873000000 adds a narrow SECURITY DEFINER
 * function that returns only the state word; this module normalizes it and
 * degrades safely when the migration has not been applied yet.
 */

export type PublicVisibilityState = "online" | "offline" | "missing";

export type PublicEntityKind = "event" | "tournament";

/** Narrow the RPC payload to a known state; anything else is unusable. */
export function normalizeVisibilityState(value: unknown): PublicVisibilityState | null {
  if (value === "online" || value === "offline" || value === "missing") return value;
  return null;
}

interface RpcClient {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

/**
 * Resolve the visibility state of a public slug.
 *
 * Returns `null` when the state cannot be determined (function not applied,
 * transport error). Callers must then fall back to their existing behaviour
 * rather than showing an offline page they cannot justify.
 */
export async function fetchVisibilityState(
  client: RpcClient,
  entity: PublicEntityKind,
  slug: string,
): Promise<PublicVisibilityState | null> {
  const { data, error } = await client.rpc("public_visibility_state", {
    _entity: entity,
    _slug: slug,
  });
  if (error) return null;
  return normalizeVisibilityState(data);
}
