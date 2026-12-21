// Online Tournaments, Phase 3 — pure provisioning rules for Lichess.
//
// Browser-safe on purpose: labels and copy are imported by the organizer UI.
// It holds no credentials, performs no I/O and never touches a token. Every
// decision that must be identical on the server and in the UI (which formats
// are offered, what a repeated click should do, what the player is told when
// Lichess refuses) lives here so both sides cannot drift.
//
// Official references used while writing this module:
//   Swiss is team-only:            https://lichess.org/swiss
//   API reference (Arena / Swiss): https://lichess-org.github.io/api/
//   Request sequencing / 429:      https://lichess.org/page/api-tips

/* -------------------------------------------------------------------------- */
/* OAuth scopes                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Phase 1 deliberately requested NO scopes: `/api/account` answers a scope-less
 * token and identity was all Phase 1 needed. Creating a tournament is a write,
 * so the organizer (and only the organizer) must re-authorize with the single
 * additional scope Lichess documents for tournament creation.
 *
 * `team:lead` is intentionally NOT requested here: it is only required for the
 * Swiss endpoint, which is gated behind the team decision gate below and is not
 * provisioned in Phase 3.
 */
export const LICHESS_ORGANIZER_SCOPES = ["tournament:write"] as const;
export const LICHESS_ORGANIZER_SCOPE_PARAM = LICHESS_ORGANIZER_SCOPES.join(" ");

/** Scope Lichess requires to create a Swiss event inside a team. */
export const LICHESS_SWISS_LEADER_SCOPE = "team:lead";

/** Splits a stored scope string ("a b" or "a,b") into comparable tokens. */
export function parseScopes(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

/** True when the stored grant may create tournaments on Lichess. */
export function hasOrganizerScope(raw: string | null | undefined): boolean {
  return parseScopes(raw).includes("tournament:write");
}

/**
 * ROOT CAUSE OF THE PHASE 3 BLOCKER.
 *
 * The first implementation treated "Lichess told us which scopes it granted"
 * as the authorization signal. Lichess does not do that: nothing about the
 * grant comes back on the callback URL, and the token response may carry no
 * `scope` field at all. The result was an empty stored scope string, so the
 * organizer could authorize successfully and still never reach the Create
 * button.
 *
 * The signal is therefore what ChessManager REQUESTED for a callback that
 * completed successfully, with any scope Lichess does echo preferred when it
 * is present. The token itself remains the only real authority: if it turns
 * out to lack the permission, the create call returns 401/403 and the
 * connection is flagged for reauthorization.
 */
export function resolveKnownScopes(
  grantedByProvider: string | null | undefined,
  requestedByApp: string | null | undefined,
): string {
  const granted = parseScopes(grantedByProvider);
  if (granted.length > 0) return granted.join(" ");
  return parseScopes(requestedByApp).join(" ");
}

/** Statuses of the organizer's Lichess authorization, as ChessManager knows it. */
export type LichessAuthorizationState = "authorized" | "needs_reauthorization";

/** HTTP statuses that mean "this token may not create tournaments". */
export function isAuthorizationFailureStatus(status: number): boolean {
  return status === 401 || status === 403;
}

/* -------------------------------------------------------------------------- */
/* Formats                                                                     */
/* -------------------------------------------------------------------------- */

/** The formats Phase 3 can actually ask Lichess to create. */
export const PROVISIONABLE_FORMATS = ["arena", "swiss"] as const;
export type ProvisionableFormat = (typeof PROVISIONABLE_FORMATS)[number];

export const FORMAT_LABELS: Record<ProvisionableFormat, string> = {
  arena: "Arena",
  swiss: "Swiss",
};

/**
 * Swiss needs a Lichess team AND a token held by a leader of that team.
 * Until a deployment configures the team id, Swiss provisioning stays closed:
 * guessing a team would produce an invalid tournament, not a working one.
 */
export function swissTeamConfigured(teamId: string | null | undefined): boolean {
  return typeof teamId === "string" && teamId.trim().length > 0;
}

export const SWISS_BLOCKED_MESSAGE =
  "Swiss tournaments can only be created by a leader of a Lichess team. No ChessManager team is configured yet, so Swiss creation is not available.";

/* -------------------------------------------------------------------------- */
/* Idempotency                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * A claim left in `linking` by a crashed or abandoned attempt must not wedge
 * the tournament forever, but the window has to be comfortably longer than a
 * Lichess round trip so two tabs cannot both decide to create.
 */
export const STALE_LINKING_MS = 2 * 60 * 1000;

export interface ExistingIntegration {
  status: string;
  external_tournament_id: string | null;
  updated_at: string;
}

export type ProvisioningAction =
  /** A live external tournament already exists — hand back the same mapping. */
  | { action: "reuse" }
  /** Another request is mid-flight — do not start a second creation. */
  | { action: "in_progress" }
  /** Nothing live exists — this caller may claim the slot and create. */
  | { action: "create" };

/**
 * The single place that answers "what should a click do right now?".
 * Double click, refresh, retry-after-success and two organizer tabs all land
 * here, and only the `create` answer is ever allowed to call Lichess.
 */
export function decideProvisioning(
  existing: ExistingIntegration | null,
  now: number = Date.now(),
): ProvisioningAction {
  if (!existing) return { action: "create" };
  if (existing.status === "linked" && existing.external_tournament_id) return { action: "reuse" };
  if (existing.status === "linking") {
    const startedAt = Date.parse(existing.updated_at);
    const stale = Number.isFinite(startedAt) && now - startedAt > STALE_LINKING_MS;
    return stale ? { action: "create" } : { action: "in_progress" };
  }
  // 'draft' and 'failed' are both "nothing external exists"; 'detached' rows
  // are history and are never read as the active integration.
  return { action: "create" };
}

/* -------------------------------------------------------------------------- */
/* Request payloads                                                            */
/* -------------------------------------------------------------------------- */

/** Lichess rejects longer names outright, so clamp rather than fail late. */
export const LICHESS_NAME_MAX = 30;

export function lichessTournamentName(name: string): string {
  const cleaned = name.replace(/\s+/g, " ").trim();
  return (cleaned.length > LICHESS_NAME_MAX ? cleaned.slice(0, LICHESS_NAME_MAX) : cleaned).trim();
}

/* -------------------------------------------------------------------------- */
/* Time control (configurable, never hard-coded at the provider)               */
/* -------------------------------------------------------------------------- */

/**
 * The organizer's chosen clock, in the units the official Lichess Arena
 * endpoint documents: `clockTime` in MINUTES, `clockIncrement` in SECONDS
 * (https://lichess-org.github.io/api/). ChessManager stores the choice and
 * passes it through; the provider layer never invents one.
 */
export interface ArenaTimeControl {
  /** Initial clock in minutes. */
  clockTime: number;
  /** Increment in seconds. */
  clockIncrement: number;
}

/**
 * Lichess speed classification, from its own estimated game duration:
 * `initial + 40 × increment` seconds.
 */
export type LichessSpeed = "UltraBullet" | "Bullet" | "Blitz" | "Rapid" | "Classical";

export function lichessSpeedOf(tc: ArenaTimeControl): LichessSpeed {
  // Official Lichess FAQ time-control classification: 10+0 is Blitz even
  // though the generic estimate formula would land it in Rapid.
  if (tc.clockTime === 10 && tc.clockIncrement === 0) return "Blitz";
  const estimate = tc.clockTime * 60 + tc.clockIncrement * 40;
  if (estimate < 30) return "UltraBullet";
  if (estimate < 180) return "Bullet";
  if (estimate < 480) return "Blitz";
  if (estimate < 1500) return "Rapid";
  return "Classical";
}

/** "10+5". */
export function formatTimeControl(tc: ArenaTimeControl): string {
  return `${tc.clockTime}+${tc.clockIncrement}`;
}

/** "10+5 Rapid" — one wording for the card, the toasts and the tests. */
export function describeTimeControl(tc: ArenaTimeControl): string {
  return `${formatTimeControl(tc)} ${lichessSpeedOf(tc)}`;
}

/**
 * The documented Board API restriction (lichess.org/page/eboards): normal
 * accounts may play Rapid, Classical and Correspondence. Blitz is only
 * available for direct challenges, games vs AI and bulk pairing — so a Blitz
 * Arena can never be played through ChessManager, and 3+2 is deliberately not
 * offered anywhere. 10+0 is Blitz per the Lichess FAQ, so it is NOT Board API
 * compatible and (Phase 6 conformance fix) is no longer offered either.
 */
export function isBoardApiTimeControl(tc: ArenaTimeControl): boolean {
  const speed = lichessSpeedOf(tc);
  return speed === "Rapid" || speed === "Classical";
}

/**
 * Organizer-readable reason why a clock cannot be used, or null when it can.
 * This is the backstop behind the preset list: a clock whose games could not
 * be played inside ChessManager must never reach `POST /api/tournament`.
 */
export function describeTimeControlProblem(tc: ArenaTimeControl): string | null {
  if (isBoardApiTimeControl(tc)) return null;
  return `Lichess does not allow ${describeTimeControl(tc)} games to be played through ChessManager (only Rapid and Classical are available to the Board API). Choose a longer time control.`;
}

/** The Phase 6 POC clock, and the product default for a new online tournament. */
export const DEFAULT_ARENA_TIME_CONTROL: ArenaTimeControl = { clockTime: 10, clockIncrement: 5 };

/**
 * The choices an organizer may pick. 10+5 (Rapid) is the Phase 6 POC default;
 * 15+10 is Rapid; 25+0 and 30+20 are Classical — every preset is Board API
 * compatible. The former 10+0 preset was removed by the Phase 6 conformance
 * fix: it is Blitz per the Lichess FAQ, so its games cannot be played through
 * the Board API at all and the tournament would only be playable on
 * lichess.org.
 */
export const ARENA_TIME_CONTROL_PRESETS = [
  { id: "10+5", clockTime: 10, clockIncrement: 5 },
  { id: "15+10", clockTime: 15, clockIncrement: 10 },
  { id: "25+0", clockTime: 25, clockIncrement: 0 },
  { id: "30+20", clockTime: 30, clockIncrement: 20 },
] as const;

export type ArenaTimeControlPresetId = (typeof ARENA_TIME_CONTROL_PRESETS)[number]["id"];

export function timeControlPresetId(tc: ArenaTimeControl): string {
  return formatTimeControl(tc);
}

export function timeControlFromPresetId(id: string): ArenaTimeControl | null {
  const found = ARENA_TIME_CONTROL_PRESETS.find((preset) => preset.id === id);
  return found ? { clockTime: found.clockTime, clockIncrement: found.clockIncrement } : null;
}

/**
 * Reads the organizer's stored choice out of the integration record's
 * `metadata` (the Phase 2 home for provider-shaped settings). Missing or
 * malformed values fall back to the documented default.
 *
 * Phase 6 conformance fix: a stored clock that is *not* Board-API playable is
 * returned unchanged instead of being silently rewritten to the default. A
 * silent rewrite made ChessManager's record disagree with the tournament that
 * actually exists on Lichess; the clock is instead refused explicitly at the
 * points where it matters (selection and creation).
 */
export function readStoredTimeControl(metadata: unknown): ArenaTimeControl {
  if (!metadata || typeof metadata !== "object") return DEFAULT_ARENA_TIME_CONTROL;
  const raw = (metadata as Record<string, unknown>)["time_control"];
  if (!raw || typeof raw !== "object") return DEFAULT_ARENA_TIME_CONTROL;
  const record = raw as Record<string, unknown>;
  const clockTime = Number(record["clockTime"]);
  const clockIncrement = Number(record["clockIncrement"]);
  if (!Number.isFinite(clockTime) || !Number.isFinite(clockIncrement)) {
    return DEFAULT_ARENA_TIME_CONTROL;
  }
  if (clockTime <= 0 || clockIncrement < 0) return DEFAULT_ARENA_TIME_CONTROL;
  return { clockTime, clockIncrement };
}

export interface ArenaCreateInput extends ArenaTimeControl {
  name: string;
  /** Arena duration in minutes. */
  minutes: number;
  rated: boolean;
}

/* -------------------------------------------------------------------------- */
/* Arena duration constraint (official Lichess Arena API)                      */
/* -------------------------------------------------------------------------- */

/**
 * The Arena endpoint (https://lichess-org.github.io/api/, api-tournament.yaml)
 * enforces a ratio between the tournament duration and one estimated game:
 *
 *   3 <= (minutes * 60) / (96 * clockTime + 48 * clockIncrement + 15) <= 150
 *
 * A 10+5 Arena over 60 minutes gives 3600 / 1215 = 2.96 — below the minimum,
 * which is exactly the 400 Lichess returned. 70 minutes gives 3.46 and passes.
 */
export const ARENA_DURATION_RATIO_MIN = 3;
export const ARENA_DURATION_RATIO_MAX = 150;

/** `96 * clockTime + 48 * clockIncrement + 15`, the estimated game in seconds. */
export function arenaEstimatedGameSeconds(tc: ArenaTimeControl): number {
  return 96 * tc.clockTime + 48 * tc.clockIncrement + 15;
}

/** The ratio Lichess checks. */
export function arenaDurationRatio(tc: ArenaTimeControl, minutes: number): number {
  return (minutes * 60) / arenaEstimatedGameSeconds(tc);
}

/** Smallest whole-minute duration Lichess accepts for this clock. */
export function minArenaMinutes(tc: ArenaTimeControl): number {
  return Math.ceil((ARENA_DURATION_RATIO_MIN * arenaEstimatedGameSeconds(tc)) / 60);
}

/** Largest whole-minute duration Lichess accepts for this clock. */
export function maxArenaMinutes(tc: ArenaTimeControl): number {
  return Math.floor((ARENA_DURATION_RATIO_MAX * arenaEstimatedGameSeconds(tc)) / 60);
}

export function isValidArenaDuration(tc: ArenaTimeControl, minutes: number): boolean {
  if (!Number.isFinite(minutes) || minutes <= 0) return false;
  return minutes >= minArenaMinutes(tc) && minutes <= maxArenaMinutes(tc);
}

/**
 * The official `minutes` enum from the Arena endpoint specification
 * (api-tournament.yaml). Lichess rejects any other duration with a 400, so a
 * value that merely satisfies the ratio is not enough — it must also be one of
 * these. Phase 6 conformance fix: rounding to the next ten minutes produced
 * 130 (25+0) and 200 (30+20), neither of which is an allowed value.
 */
export const ARENA_OFFICIAL_MINUTES = [
  20, 25, 30, 35, 40, 45, 50, 55, 60, 70, 80, 90, 100, 110, 120, 150, 180, 210, 240, 270, 300, 330,
  360, 420, 480, 540, 600, 720,
] as const;

/** True when the duration is one of the officially enumerated Arena lengths. */
export function isOfficialArenaMinutes(minutes: number): boolean {
  return (ARENA_OFFICIAL_MINUTES as readonly number[]).includes(minutes);
}

/**
 * Local guard so a known-invalid combination never reaches Lichess. Returns an
 * organizer-readable reason, or null when the settings satisfy the constraint.
 */
export function describeArenaDurationProblem(tc: ArenaTimeControl, minutes: number): string | null {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return "The tournament duration must be a positive number of minutes.";
  }
  const min = minArenaMinutes(tc);
  const max = maxArenaMinutes(tc);
  if (minutes < min) {
    return `A ${formatTimeControl(tc)} tournament must run for at least ${min} minutes on Lichess. Increase the duration (the ${formatTimeControl(tc)} Phase 6 setting uses 70 minutes).`;
  }
  if (minutes > max) {
    return `A ${formatTimeControl(tc)} tournament may run for at most ${max} minutes on Lichess. Reduce the duration.`;
  }
  if (!isOfficialArenaMinutes(minutes)) {
    return `Lichess only accepts certain tournament durations. ${minutes} minutes is not one of them — use ${arenaMinutesFor(tc, minutes)} minutes instead.`;
  }
  return null;
}

/**
 * The duration used for a chosen clock: the preferred length, raised to the
 * nearest OFFICIAL Arena duration that also satisfies the documented ratio
 * bounds. The stored ChessManager time control is never touched — this is only
 * the `minutes` value sent to Lichess when provisioning.
 *
 *   10+5  → 70   15+10 → 100   25+0 → 150   30+20 → 210
 */
export function arenaMinutesFor(
  tc: ArenaTimeControl,
  preferredMinutes: number = ARENA_SHAPE_DEFAULTS.minutes,
): number {
  const min = minArenaMinutes(tc);
  const max = maxArenaMinutes(tc);
  const wanted = Number.isFinite(preferredMinutes) ? Math.max(preferredMinutes, min) : min;
  const allowed = (ARENA_OFFICIAL_MINUTES as readonly number[]).filter(
    (value) => value >= min && value <= max,
  );
  // Smallest official value at or above the wanted length; if the wanted
  // length exceeds every allowed value, use the largest one that still fits.
  const atOrAbove = allowed.find((value) => value >= wanted);
  if (atOrAbove !== undefined) return atOrAbove;
  const last = allowed[allowed.length - 1];
  if (last !== undefined) return last;
  // No official value satisfies this clock's bounds (not reachable for any
  // supported preset); fall back to the previous ratio-only behaviour.
  return Math.min(Math.max(Math.ceil(min / 10) * 10, min), max);
}

/**
 * Everything about an Arena except the organizer's clock. The clock is NOT part
 * of the defaults on purpose: it comes from the tournament configuration, so a
 * hard-coded value can never be substituted for the chosen one.
 */
export const ARENA_SHAPE_DEFAULTS = { minutes: 60, rated: false } as const;

/**
 * Full Arena input for a chosen clock. The duration is the preferred default
 * raised to a length Lichess accepts for that clock — 10+5 resolves to 70
 * minutes, because 60 fails the documented minimum ratio.
 */
export function arenaCreateInput(
  name: string,
  tc: ArenaTimeControl,
  preferredMinutes: number = ARENA_SHAPE_DEFAULTS.minutes,
): ArenaCreateInput {
  return {
    name,
    ...ARENA_SHAPE_DEFAULTS,
    minutes: arenaMinutesFor(tc, preferredMinutes),
    clockTime: tc.clockTime,
    clockIncrement: tc.clockIncrement,
  };
}

/** Swiss states its clock in SECONDS — the same chosen control, converted once. */
export function swissClockFrom(tc: ArenaTimeControl): {
  clockLimit: number;
  clockIncrement: number;
} {
  return { clockLimit: Math.round(tc.clockTime * 60), clockIncrement: tc.clockIncrement };
}

/** Body for `POST /api/tournament` (form encoded). */
/**
 * Arena start delay, sent as the official `waitMinutes` parameter of
 * `POST /api/tournament` (allowed values 1,2,3,5,10,15,20,30,45,60; Lichess
 * default 5). Lichess owns the resulting `startsAt`; ChessManager keeps no
 * timer of its own.
 */
export const ARENA_START_DELAY_MINUTES = 15;

export function buildArenaCreateBody(input: ArenaCreateInput): Record<string, string> {
  return {
    name: lichessTournamentName(input.name),
    clockTime: String(input.clockTime),
    clockIncrement: String(input.clockIncrement),
    minutes: String(input.minutes),
    waitMinutes: String(ARENA_START_DELAY_MINUTES),
    rated: String(input.rated),
    variant: "standard",
  };
}

export interface SwissCreateInput {
  name: string;
  /** Clock limit in seconds. */
  clockLimit: number;
  clockIncrement: number;
  nbRounds: number;
  rated: boolean;
}

/** Body for `POST /api/swiss/new/{teamId}` (form encoded). */
export function buildSwissCreateBody(input: SwissCreateInput): Record<string, string> {
  return {
    name: lichessTournamentName(input.name),
    "clock.limit": String(input.clockLimit),
    "clock.increment": String(input.clockIncrement),
    nbRounds: String(input.nbRounds),
    rated: String(input.rated),
  };
}

/* -------------------------------------------------------------------------- */
/* Errors and links                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Turns a provider HTTP status into copy an organizer can act on. Raw Lichess
 * payloads, tokens and stack traces never reach the browser.
 */
export function describeLichessFailure(status: number): string {
  if (status === 401 || status === 403) {
    return "Lichess refused the request with the current authorization. Re-authorize the organizer account and try again.";
  }
  if (status === 400 || status === 422) {
    return "Lichess rejected the tournament settings. Check the tournament name and timings, then try again.";
  }
  if (status === 429) {
    return "Lichess is rate limiting us right now. Wait a minute and try again.";
  }
  if (status >= 500) {
    return "Lichess is temporarily unavailable. Nothing was created — please try again shortly.";
  }
  return "We couldn't create the tournament on Lichess. Nothing was created — please try again.";
}

export function lichessTournamentUrl(format: ProvisionableFormat, externalId: string): string {
  return format === "swiss"
    ? `https://lichess.org/swiss/${externalId}`
    : `https://lichess.org/tournament/${externalId}`;
}

/** The three states the organizer card can be in, in order. */
export const PROVISIONING_LABELS = {
  authorizationRequired: "Authorization required",
  authorizationComplete: "✓ Authorization complete",
  tournamentCreated: "✓ Tournament created",
  authorize: "Authorize",
  create: "Create on Lichess",
  open: "Open Lichess Tournament",
  unlink: "Unlink",
  unlinkTitle: "Unlink this Lichess tournament?",
  unlinkConfirm:
    "This removes the link between this ChessManager tournament and the Lichess tournament. The ChessManager tournament, its players and its enrollments are not changed, and the Lichess tournament itself is not deleted. Nothing new is created automatically.",
  unlinkCancel: "Keep link",
} as const;

/** Organizer-facing copy shared by the card and its toasts. */
export const PROVISIONING_MESSAGES = {
  authorizationComplete: "Lichess authorization complete.",
  reauthorize:
    "Lichess did not accept the tournament permission for this account. Authorize again, approving tournament creation.",
  created: "Lichess tournament created.",
  reused: "This tournament is already linked to Lichess.",
  inProgress: "A creation attempt is already running. Give it a moment and refresh.",
  needsAuthorization:
    "Authorize ChessManager to create tournaments on your Lichess account, then try again.",
  notConnected: "Connect your Lichess account in Settings before creating an online tournament.",
  offline: "Only online tournaments can be created on Lichess.",
  failed: "We couldn't create the tournament on Lichess.",
  unlinked: "Lichess tournament unlinked. Nothing was created.",
  nothingToUnlink: "This tournament is not linked to a Lichess tournament.",
  unlinkFailed: "We couldn't unlink the Lichess tournament. Please try again.",
  /** Phase 5 role separation: participants are not organizers. */
  notManager: "Only the tournament organizer can set up this tournament on Lichess.",
} as const;
