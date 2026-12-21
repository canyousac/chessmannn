// Phase 6.0 Sprint 2 — QR payload parsing (pure).
//
// Two payload shapes must resolve to the same registration token:
//   1. the pass QR already in the field:  https://<domain>/status/<token>
//   2. the future compact payload:        CMCHECK:<token>
// A bare token is accepted too, so a scanner or manual paste of the token
// itself still works. Nothing about the generated pass QR changes.

/** Prefix reserved for the compact tournament-day payload. */
export const COMPACT_QR_PREFIX = "CMCHECK:";

/** Public registration tokens are unguessable url-safe strings. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

function clean(value: string): string {
  return value.trim().replace(/^["']|["']$/g, "");
}

function fromPath(pathname: string): string | null {
  const match = /\/status\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  return match?.[1] ?? null;
}

/**
 * Extracts the registration token from any supported QR payload.
 * Returns `null` when the payload is not a check-in QR at all.
 */
export function parseCheckInQr(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const value = clean(raw);
  if (value === "") return null;

  if (value.toUpperCase().startsWith(COMPACT_QR_PREFIX)) {
    const token = clean(value.slice(COMPACT_QR_PREFIX.length));
    return TOKEN_PATTERN.test(token) ? token : null;
  }

  if (/^https?:\/\//i.test(value)) {
    let pathname: string;
    try {
      pathname = new URL(value).pathname;
    } catch {
      return null;
    }
    const token = fromPath(pathname);
    return token !== null && TOKEN_PATTERN.test(token) ? token : null;
  }

  if (value.startsWith("/")) {
    const token = fromPath(value.split("?")[0] ?? value);
    return token !== null && TOKEN_PATTERN.test(token) ? token : null;
  }

  return TOKEN_PATTERN.test(value) ? value : null;
}

/** Builds the compact payload for a token (used by future pass revisions). */
export function buildCompactCheckInQr(token: string): string {
  return `${COMPACT_QR_PREFIX}${token}`;
}
