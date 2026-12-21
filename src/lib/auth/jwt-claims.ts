// Phase 6 — pure claim rules for a Supabase access token.
//
// Browser-safe on purpose: no I/O, no crypto, no secrets. It only reads the
// unverified parts of a token so the server can decide HOW to verify it, and
// applies the claim rules AFTER a signature has been verified elsewhere.
//
// Nothing here ever accepts a token on its own. A signature check always
// happens first; these helpers decide whether a *verified* token still says
// what it must say (right issuer, right audience, not expired, has a subject).

/** Signature algorithms we can verify locally against the published keys. */
export const ASYMMETRIC_ALGS = ["RS256", "RS512", "ES256", "ES384", "ES512", "EdDSA"] as const;

export type JwtHeader = { alg?: string; kid?: string; typ?: string };

export type JwtPayload = {
  sub?: string;
  email?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  iat?: number;
  session_id?: string;
};

function decodeSegment(segment: string): unknown {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const base64 = padded + "=".repeat((4 - (padded.length % 4)) % 4);
  try {
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

/** The token header, unverified. Used only to choose a verification route. */
export function readJwtHeader(token: string): JwtHeader | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0]) return null;
  const header = decodeSegment(parts[0]);
  return header && typeof header === "object" ? (header as JwtHeader) : null;
}

/** True when the token is signed with a key whose public half is published. */
export function isLocallyVerifiable(token: string): boolean {
  const header = readJwtHeader(token);
  const alg = header?.alg;
  return Boolean(alg && (ASYMMETRIC_ALGS as readonly string[]).includes(alg));
}

/** Where the published verification keys live for a Supabase project. */
export function jwksUrl(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/auth/v1/.well-known/jwks.json`;
}

/** The issuer a Supabase access token must carry. */
export function expectedIssuer(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/auth/v1`;
}

export type ClaimCheck =
  | { ok: true; id: string; email: string | null }
  | { ok: false; reason: "no_subject" | "wrong_issuer" | "wrong_audience" | "expired" };

/**
 * The claim rules applied to an already signature-verified token.
 *
 * Deliberately strict: a token from another project, a token minted for
 * another audience, or an expired token is refused even though its signature
 * is valid.
 */
export function checkAccessTokenClaims(
  payload: JwtPayload,
  options: { issuer: string; now?: number },
): ClaimCheck {
  const now = options.now ?? Date.now();
  if (typeof payload.sub !== "string" || !payload.sub) return { ok: false, reason: "no_subject" };
  if (payload.iss !== options.issuer) return { ok: false, reason: "wrong_issuer" };
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audience.includes("authenticated")) return { ok: false, reason: "wrong_audience" };
  if (typeof payload.exp !== "number" || payload.exp * 1000 <= now) {
    return { ok: false, reason: "expired" };
  }
  return {
    ok: true,
    id: payload.sub,
    email: typeof payload.email === "string" ? payload.email : null,
  };
}

/**
 * How long a locally verified identity may be reused without re-checking the
 * signature. Short by design: the saving is on a burst of calls, not on the
 * lifetime of the token.
 */
export const LOCAL_IDENTITY_TTL_MS = 60_000;
