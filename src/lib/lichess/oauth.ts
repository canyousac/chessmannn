// Online Tournaments, Phase 1 — Lichess OAuth2 (PKCE) constants and pure helpers.
//
// Lichess is a *public* OAuth client: there is no client secret, the client id
// is a plain public identifier and PKCE (S256) is what proves the token
// exchange belongs to the browser that started the flow.
// Reference: https://lichess.org/api#tag/OAuth
//
// This module is browser-safe on purpose (wording is imported by the UI), but
// it holds no credentials: the verifier, the exchange and the token all live
// server-side.

export const LICHESS_ORIGIN = "https://lichess.org";
export const LICHESS_AUTHORIZE_URL = `${LICHESS_ORIGIN}/oauth`;
export const LICHESS_TOKEN_URL = `${LICHESS_ORIGIN}/api/token`;
export const LICHESS_ACCOUNT_URL = `${LICHESS_ORIGIN}/api/account`;
export const LICHESS_REVOKE_URL = `${LICHESS_ORIGIN}/api/token`;

/**
 * Phase 1 needs exactly one thing: proof of which Lichess user authorized us.
 * `/api/account` works with a scope-less token, so no scope is requested —
 * the smallest possible grant. Tournament/board scopes belong to later phases.
 */
export const LICHESS_SCOPES: readonly string[] = [];
export const LICHESS_SCOPE_PARAM = LICHESS_SCOPES.join(" ");

/** Callback path registered as the OAuth redirect URI. */
export const LICHESS_CALLBACK_PATH = "/api/public/lichess/callback";

/** Where the callback returns the player once the flow finishes. */
export const LICHESS_RETURN_PATH = "/settings?section=profile";

/** Pending authorizations are valid for ten minutes. */
export const LICHESS_STATE_TTL_MS = 10 * 60 * 1000;

/** Outcome reported back to the UI through the return URL. */
export type LichessCallbackOutcome = "connected" | "cancelled" | "error";

/**
 * What the organizer/player asked for when the flow started.
 *
 * Lichess does NOT report the granted scopes back on the callback URL, and its
 * token response may omit `scope` entirely, so the granted set can never be the
 * success signal. ChessManager therefore remembers what IT requested, encoded
 * into the server-minted, single-use `state` value. The purpose is still not
 * user input: the state row is created server-side for the signed-in account
 * and consumed once, so the callback cannot be talked into a larger grant.
 */
export type LichessAuthPurpose = "identity" | "organizer" | "team" | "play" | "play_team" | "board";

const STATE_PREFIX: Record<LichessAuthPurpose, string> = {
  identity: "id",
  organizer: "org",
  /** Phase 4: the player's own `team:write` grant, asked for separately. */
  team: "team",
  /** Phase 5, Arena (and Swiss when already eligible): `tournament:write`. */
  play: "play",
  /** Phase 5, Swiss without team membership yet: team + tournament write. */
  play_team: "playteam",
  /** Phase 6: `board:play`, kept alongside participation. */
  board: "board",
};

/** Builds the opaque state value, tagging it with the requested purpose. */
export function encodeOAuthState(purpose: LichessAuthPurpose, random: string): string {
  return `${STATE_PREFIX[purpose]}.${random}`;
}

/** Reads the purpose back out of a state value. Unknown tags mean identity. */
export function decodeOAuthStatePurpose(state: string): LichessAuthPurpose {
  if (state.startsWith(`${STATE_PREFIX.organizer}.`)) return "organizer";
  if (state.startsWith(`${STATE_PREFIX.board}.`)) return "board";
  // `playteam.` is checked before `play.` so the wider grant is never
  // mistaken for the narrower one when the callback records what was asked.
  if (state.startsWith(`${STATE_PREFIX.play_team}.`)) return "play_team";
  if (state.startsWith(`${STATE_PREFIX.play}.`)) return "play";
  if (state.startsWith(`${STATE_PREFIX.team}.`)) return "team";
  return "identity";
}

export function isLichessCallbackOutcome(value: unknown): value is LichessCallbackOutcome {
  return value === "connected" || value === "cancelled" || value === "error";
}

/** User-facing copy. Raw provider payloads are never shown. */
export const LICHESS_MESSAGES = {
  connected: "Lichess account connected.",
  cancelled: "Lichess connection cancelled. Nothing was changed.",
  error: "We couldn't connect your Lichess account. Please try again.",
  disconnected: "Lichess account disconnected.",
  disconnectFailed: "We couldn't disconnect your Lichess account. Please try again.",
  startFailed: "We couldn't start the Lichess connection. Please try again.",
} as const;

/**
 * Builds the Lichess authorization URL for a PKCE flow.
 *
 * `scope` is optional and defaults to the Phase 1 scope-less identity grant.
 * Phase 3 passes the organizer scope explicitly, so asking for tournament
 * creation rights is always a deliberate, separate consent — a player
 * connecting an account never receives write permissions.
 */
export function buildLichessAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scope?: string;
}): string {
  const url = new URL(LICHESS_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("state", params.state);
  const scope = params.scope ?? LICHESS_SCOPE_PARAM;
  if (scope) url.searchParams.set("scope", scope);
  return url.toString();
}

/** Return URL the callback redirects to, carrying only a coarse outcome. */
export function buildLichessReturnUrl(origin: string, outcome: LichessCallbackOutcome): string {
  const separator = LICHESS_RETURN_PATH.includes("?") ? "&" : "?";
  return `${origin}${LICHESS_RETURN_PATH}${separator}lichess=${outcome}`;
}
