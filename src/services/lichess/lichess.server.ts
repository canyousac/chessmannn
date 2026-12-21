// Online Tournaments, Phase 1 — server-only Lichess OAuth work.
//
// `*.server.ts` is blocked from every client bundle, so the client id, the
// PKCE verifier, the token exchange and the encryption key can only ever run
// here. Nothing in this file is logged: no code, no verifier, no token.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { serverError } from "@/lib/server-error";
import {
  LICHESS_ACCOUNT_URL,
  LICHESS_CALLBACK_PATH,
  LICHESS_REVOKE_URL,
  LICHESS_SCOPE_PARAM,
  encodeOAuthState,
  type LichessAuthPurpose,
  LICHESS_STATE_TTL_MS,
  LICHESS_TOKEN_URL,
} from "@/lib/lichess/oauth";
import { resolveKnownScopes } from "@/lib/lichess/provisioning";
import { resolveAppBaseUrl } from "@/lib/notifications/app-base-url.server";
import { getServiceRoleKey } from "@/integrations/supabase/client.server";

/** Public identifier sent to Lichess. Not a secret; overridable per deployment. */
export function lichessClientId(): string {
  return process.env["LICHESS_CLIENT_ID"]?.trim() || "chessmanager.in";
}

/** Absolute redirect URI. Must match the value used to start the flow exactly. */
export function lichessRedirectUri(): string {
  const base = process.env["LICHESS_REDIRECT_URI"]?.trim();
  if (base) return base.replace(/\/+$/, "");
  const origin = resolveAppBaseUrl();
  if (!origin) throw serverError("Lichess connection is not configured on this server.", 503);
  return `${origin}${LICHESS_CALLBACK_PATH}`;
}

function adminClient(): SupabaseClient {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const serviceRoleKey = getServiceRoleKey();
  if (!url || !serviceRoleKey) {
    throw serverError("Lichess connection is not configured on this server.", 503);
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/* -------------------------------------------------------------------------- */
/* PKCE                                                                        */
/* -------------------------------------------------------------------------- */

function base64Url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

export function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomBase64Url(48);
  return crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(verifier))
    .then((digest) => ({ verifier, challenge: base64Url(digest) }));
}

/**
 * Mints the single-use state value. The requested purpose is tagged onto it so
 * the callback knows what ChessManager asked Lichess for — Lichess itself never
 * reports the granted scopes back. The value is still unguessable and is still
 * bound to one signed-in account by the server-side pending row.
 */
export function createOAuthState(purpose: LichessAuthPurpose = "identity"): string {
  return encodeOAuthState(purpose, randomBase64Url(32));
}

/* -------------------------------------------------------------------------- */
/* Token encryption (AES-256-GCM)                                              */
/* -------------------------------------------------------------------------- */

async function encryptionKey(): Promise<CryptoKey | null> {
  const raw = process.env["LICHESS_TOKEN_ENC_KEY"]?.trim();
  if (!raw) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/**
 * Encrypts the access token for storage. Returns null when no key is
 * configured — the identity mapping is still saved, the token simply is not
 * persisted, which is safer than storing it in plaintext.
 */
export async function encryptToken(token: string): Promise<string | null> {
  const key = await encryptionKey();
  if (!key) return null;
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(token),
  );
  return `v1.${base64Url(iv)}.${base64Url(cipher)}`;
}

/* -------------------------------------------------------------------------- */
/* Pending authorizations                                                      */
/* -------------------------------------------------------------------------- */

export interface PendingAuthorization {
  profileId: string;
  codeVerifier: string;
  redirectUri: string;
}

export async function savePendingAuthorization(input: {
  state: string;
  profileId: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<void> {
  const supabase = adminClient();
  // One pending flow per account: a restart replaces the previous attempt.
  await supabase.from("lichess_oauth_states").delete().eq("profile_id", input.profileId);
  const { error } = await supabase.from("lichess_oauth_states").insert({
    state: input.state,
    profile_id: input.profileId,
    code_verifier: input.codeVerifier,
    redirect_uri: input.redirectUri,
    expires_at: new Date(Date.now() + LICHESS_STATE_TTL_MS).toISOString(),
  });
  if (error) throw serverError("We couldn't start the Lichess connection. Please try again.", 503);
}

/**
 * Consumes a pending authorization. Single use: the row is deleted whether or
 * not it was still valid, so a replayed callback cannot attach an account.
 */
export async function consumePendingAuthorization(
  state: string,
): Promise<PendingAuthorization | null> {
  const supabase = adminClient();
  const { data } = await supabase
    .from("lichess_oauth_states")
    .select("profile_id, code_verifier, redirect_uri, expires_at")
    .eq("state", state)
    .maybeSingle();
  await supabase.from("lichess_oauth_states").delete().eq("state", state);
  if (!data) return null;
  if (new Date(String(data.expires_at)).getTime() < Date.now()) return null;
  return {
    profileId: String(data.profile_id),
    codeVerifier: String(data.code_verifier),
    redirectUri: String(data.redirect_uri),
  };
}

/** Housekeeping: drop expired pending rows. Failures are non-fatal. */
export async function purgeExpiredAuthorizations(): Promise<void> {
  try {
    const supabase = adminClient();
    await supabase.from("lichess_oauth_states").delete().lt("expires_at", new Date().toISOString());
  } catch {
    /* housekeeping only */
  }
}

/* -------------------------------------------------------------------------- */
/* Lichess API                                                                 */
/* -------------------------------------------------------------------------- */

export interface LichessIdentity {
  id: string;
  username: string;
}

/** Exchanges the authorization code for an access token. */
export async function exchangeCodeForToken(input: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{ accessToken: string; scopes: string }> {
  const response = await fetch(LICHESS_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      client_id: lichessClientId(),
    }),
  });
  if (!response.ok) throw serverError("Lichess rejected the connection.", 502);
  const payload = (await response.json()) as { access_token?: unknown; scope?: unknown };
  const accessToken = typeof payload.access_token === "string" ? payload.access_token : "";
  if (!accessToken) throw serverError("Lichess rejected the connection.", 502);
  const scopes = typeof payload.scope === "string" ? payload.scope : LICHESS_SCOPE_PARAM;
  return { accessToken, scopes };
}

/** Confirms who the token belongs to. This is the durable identity. */
export async function fetchLichessIdentity(accessToken: string): Promise<LichessIdentity> {
  const response = await fetch(LICHESS_ACCOUNT_URL, {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
  });
  if (!response.ok) throw serverError("Lichess did not confirm the account.", 502);
  const payload = (await response.json()) as { id?: unknown; username?: unknown };
  const id = typeof payload.id === "string" ? payload.id.toLowerCase() : "";
  const username = typeof payload.username === "string" ? payload.username : id;
  if (!id) throw serverError("Lichess did not confirm the account.", 502);
  return { id, username };
}

/** Best-effort token revocation on disconnect. Never blocks the disconnect. */
export async function revokeLichessToken(accessToken: string): Promise<void> {
  try {
    await fetch(LICHESS_REVOKE_URL, {
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}` },
    });
  } catch {
    /* the local connection is removed regardless */
  }
}

/* -------------------------------------------------------------------------- */
/* Connection persistence                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Saves the mapping for the account that STARTED the flow. The profile id comes
 * from the server-side pending authorization, never from the callback query,
 * so a callback cannot attach a Lichess identity to another ChessManager user.
 */
export async function saveLichessConnection(input: {
  profileId: string;
  identity: LichessIdentity;
  accessToken: string;
  /** Scope string echoed by Lichess, if any. Often empty — see below. */
  scopes: string;
  /** What ChessManager asked for. Used when Lichess echoes nothing. */
  requestedScopes: string;
}): Promise<void> {
  const supabase = adminClient();
  const encrypted = await encryptToken(input.accessToken);

  // A Lichess identity can only be actively claimed once; release any stale
  // claim held by a different ChessManager account before upserting.
  await supabase
    .from("player_lichess_accounts")
    .update({ connection_status: "disconnected", access_token_encrypted: null })
    .eq("lichess_user_id", input.identity.id)
    .neq("profile_id", input.profileId);

  const { error } = await supabase.from("player_lichess_accounts").upsert(
    {
      profile_id: input.profileId,
      lichess_user_id: input.identity.id,
      lichess_username: input.identity.username,
      access_token_encrypted: encrypted,
      scopes: resolveKnownScopes(input.scopes, input.requestedScopes),
      connection_status: "connected",
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "profile_id" },
  );
  if (error) throw serverError("We couldn't save your Lichess connection.", 503);
}

/**
 * Flags the connection as needing a fresh authorization.
 *
 * Called only when Lichess itself refuses a create with 401/403, i.e. the token
 * really does not carry `tournament:write`. Clearing the known scopes puts the
 * card back into "Authorization required" without touching the identity
 * mapping, so the organizer simply authorizes again. Never called speculatively.
 */
export async function markNeedsReauthorization(profileId: string): Promise<void> {
  try {
    const supabase = adminClient();
    await supabase
      .from("player_lichess_accounts")
      .update({ scopes: "", updated_at: new Date().toISOString() })
      .eq("profile_id", profileId);
    // A permission that has to be granted again cannot be relied on from a
    // remembered live-game authorization.
    const { forgetPlayerAuthorizations } =
      await import("@/services/online/liveAuthorization.server");
    forgetPlayerAuthorizations(profileId);
  } catch {
    /* the caller already surfaces the real, human-readable error */
  }
}

/* -------------------------------------------------------------------------- */
/* Token retrieval (server-only)                                               */
/* -------------------------------------------------------------------------- */

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Decrypts one stored ciphertext. No database read: the caller already has the
 * stored value (for example from the single-round-trip authorization read), so
 * this is pure local work and the plaintext never leaves this process.
 */
export async function decryptStoredValue(stored: string | null): Promise<string | null> {
  try {
    if (typeof stored !== "string" || !stored.startsWith("v1.")) return null;
    const key = await encryptionKey();
    if (!key) return null;
    const [, iv, payload] = stored.split(".");
    if (!iv || !payload) return null;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64Url(iv) },
      key,
      fromBase64Url(payload),
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/**
 * Decrypts the stored access token for one account. Server-only; the plaintext
 * never leaves this process.
 */
export async function decryptStoredToken(profileId: string): Promise<string | null> {
  try {
    const supabase = adminClient();
    const { data } = await supabase
      .from("player_lichess_accounts")
      .select("access_token_encrypted")
      .eq("profile_id", profileId)
      .maybeSingle();
    return await decryptStoredValue(data?.access_token_encrypted ?? null);
  } catch {
    return null;
  }
}
