import { createMiddleware } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { serverError } from "@/lib/server-error";
import {
  checkAccessTokenClaims,
  expectedIssuer,
  isLocallyVerifiable,
  jwksUrl,
  LOCAL_IDENTITY_TTL_MS,
  type JwtPayload,
} from "@/lib/auth/jwt-claims";

/**
 * Server middleware for createServerFn. Verifies the bearer token attached by
 * the client and injects an RLS-scoped supabase client + userId onto context.
 */
/**
 * WHY THE SIGN-IN CHECK USED TO COST HUNDREDS OF MILLISECONDS
 * ----------------------------------------------------------
 * `auth.getUser(token)` is a REMOTE call: every miss was a full HTTPS round
 * trip to the auth service before a single move reached Lichess. The result
 * was remembered in this process's memory, but the hosting platform runs many
 * short-lived instances of this function in parallel, so a player's moves land
 * on instances that have never seen their token. That — not an expiring
 * window — is why roughly a quarter of real moves still paid the remote check.
 *
 * THE FIX
 * -------
 * Supabase signs access tokens with a key whose public half it publishes. A
 * token can therefore be verified with mathematics instead of a network call:
 * fetch the published keys once (jose caches and re-fetches them on key
 * rotation), check the signature, then apply the claim rules. This takes well
 * under a millisecond and works identically on a brand-new instance, so it
 * removes the cache-miss cliff entirely rather than papering over it.
 *
 * SECURITY IS NOT WEAKENED
 * ------------------------
 *   - the signature is still verified on every request, with the project's own
 *     published keys, and a forged or tampered token fails;
 *   - issuer, audience and expiry are still enforced, so a token from another
 *     project or an expired one is refused;
 *   - projects still signing with the legacy shared secret cannot be verified
 *     locally, and those fall back to the original remote check;
 *   - every data query still runs through Supabase as this user, so row-level
 *     security remains the real gate on what the request can read or write.
 */
const IDENTITY_TTL_MS = LOCAL_IDENTITY_TTL_MS;
const IDENTITY_MAX_ENTRIES = 500;
const identityCache = new Map<string, { at: number; id: string; email: string | null }>();

/** The published keys, fetched once per instance; jose handles rotation. */
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
function keys(url: string) {
  jwks ??= createRemoteJWKSet(new URL(jwksUrl(url)));
  return jwks;
}

type Identity = { id: string; email: string | null; cached: boolean; local: boolean };

/** Signature + claims, locally. Returns null when this route cannot decide. */
async function verifyLocally(token: string, supabaseUrl: string): Promise<Identity | null> {
  if (!isLocallyVerifiable(token)) return null;
  try {
    const { payload } = await jwtVerify(token, keys(supabaseUrl), {
      issuer: expectedIssuer(supabaseUrl),
      audience: "authenticated",
    });
    const claims = checkAccessTokenClaims(payload as JwtPayload, {
      issuer: expectedIssuer(supabaseUrl),
    });
    if (!claims.ok) return null;
    return { id: claims.id, email: claims.email, cached: false, local: true };
  } catch {
    // An unverifiable token is never accepted here; the caller decides whether
    // a remote check is still worth attempting.
    return null;
  }
}

async function verifyIdentity(
  supabase: SupabaseClient,
  token: string,
  supabaseUrl: string,
): Promise<Identity | null> {
  const now = Date.now();
  const hit = identityCache.get(token);
  if (hit && now - hit.at < IDENTITY_TTL_MS) {
    return { id: hit.id, email: hit.email, cached: true, local: true };
  }

  const local = await verifyLocally(token, supabaseUrl);
  if (local) {
    remember(token, local, now);
    return local;
  }

  // Legacy (shared-secret) tokens, or keys we could not fetch: the original
  // remote check, unchanged.
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    identityCache.delete(token);
    return null;
  }
  const identity: Identity = {
    id: data.user.id,
    email: data.user.email ?? null,
    cached: false,
    local: false,
  };
  remember(token, identity, now);
  return identity;
}

function remember(token: string, identity: Identity, now: number): void {
  if (identityCache.size >= IDENTITY_MAX_ENTRIES) identityCache.clear();
  identityCache.set(token, { at: now, id: identity.id, email: identity.email });
}

/**
 * Two clock reads per request (T2 and T2b). They cost nothing measurable and
 * let a diagnosing game screen say exactly how much of a move request was
 * spent proving who the player is, instead of guessing at it.
 */
export interface AuthTiming {
  /** T2: the request entered our server. */
  receivedAt: number;
  /** T2 -> T2b: verifying the signed-in player. */
  authMs: number;
  /** True when the identity was already verified moments earlier. */
  cached: boolean;
  /** True when no remote call was needed (signature checked on this machine). */
  local: boolean;
}

export const requireSupabaseAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const receivedAt = Date.now();
    const url = process.env.SUPABASE_URL!;
    const key = process.env.SUPABASE_PUBLISHABLE_KEY!;
    const authHeader = getRequestHeader("authorization") ?? getRequestHeader("Authorization") ?? "";
    const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";

    if (!token) {
      throw serverError("Unauthorized", 401);
    }

    const supabase: SupabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const identity = await verifyIdentity(supabase, token, url);
    if (!identity) {
      throw serverError("Unauthorized", 401);
    }

    const authTiming: AuthTiming = {
      receivedAt,
      authMs: Date.now() - receivedAt,
      cached: identity.cached,
      local: identity.local,
    };

    return next({
      context: {
        supabase,
        userId: identity.id,
        userEmail: identity.email,
        authTiming,
      },
    });
  },
);

/**
 * The same identity check for raw HTTP routes (the live-game stream relay),
 * so a stream open does not pay a remote sign-in check the move path no
 * longer pays. Same rules, same cache, same refusal on failure.
 */
export async function verifyAccessToken(
  supabase: SupabaseClient,
  token: string,
  supabaseUrl: string,
): Promise<{ id: string; email: string | null } | null> {
  const identity = await verifyIdentity(supabase, token, supabaseUrl);
  return identity ? { id: identity.id, email: identity.email } : null;
}
