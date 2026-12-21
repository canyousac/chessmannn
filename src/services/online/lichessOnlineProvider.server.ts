// Online Tournaments, Phase 5 — server-only participation provider.
//
// `*.server.ts` never reaches a client bundle, so the player's access token
// only ever exists inside these call frames. Nothing here is logged: not the
// token, not the Authorization header, not the raw provider body.
//
// Lichess asks API consumers to make one request at a time and to back off
// after HTTP 429 (https://lichess.org/page/api-tips), so every call in this
// process is serialized and a 429 is surfaced as "try again shortly".
//
// Only official endpoints are used. There is no scraping, no browser
// automation, no streaming of games and no polling loop: reads happen when a
// lobby is opened or an action is taken, and nowhere else.

import { serverError } from "@/lib/server-error";
import {
  absenceIsConclusive,
  isAlreadyJoinedError,
  joinFailureFrom,
  lichessLobbyPaths,
  sanitizeProviderError,
  type ExternalTournamentPhase,
  type ExternalTournamentStatus,
  type JoinFailureReason,
  type LobbyFormat,
} from "@/lib/online/participation";
import { lichessTournamentUrl } from "@/lib/lichess/provisioning";
import { LICHESS_RATE_LIMIT_COOLDOWN_MS, joinBodyParams } from "@/lib/online/pairing";

const LICHESS_ORIGIN = "https://lichess.org";
const REQUEST_TIMEOUT_MS = 15_000;
/** Safety bound on the results stream we scan for a single username. */
const MAX_RESULT_LINES = 5000;

let queue: Promise<unknown> = Promise.resolve();

/**
 * Set when Lichess answers 429. Official guidance is to wait a full minute
 * before resuming API usage, so the shared queue itself holds the line: no
 * caller — join, renewal, status read — can slip a request through early.
 */
let cooldownUntil = 0;

/** Test seam: lets the renewal tests observe the cooldown without waiting. */
export function rateLimitCooldownRemainingMs(now: number = Date.now()): number {
  return Math.max(0, cooldownUntil - now);
}

function sequence<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function request(path: string, init?: RequestInit): Promise<Response | null> {
  return sequence(async () => {
    // Still inside a 429 cooldown: refuse locally rather than add load.
    if (rateLimitCooldownRemainingMs() > 0) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${LICHESS_ORIGIN}${path}`, {
        ...init,
        signal: controller.signal,
      });
      if (response.status === 429) cooldownUntil = Date.now() + LICHESS_RATE_LIMIT_COOLDOWN_MS;
      return response;
    } catch {
      // Unreachable provider. Callers treat `null` as "couldn't check" and
      // never as a negative answer.
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Provider interface                                                          */
/* -------------------------------------------------------------------------- */

export interface ParticipationRef {
  externalId: string;
  format: LobbyFormat;
}

export type JoinOutcome =
  | { ok: true; alreadyJoined?: boolean }
  | {
      ok: false;
      reason: JoinFailureReason;
      status: number;
      /** Sanitized Lichess wording, for server-side diagnostics only. */
      providerError: string | null;
    };

/** Arena-only, started-Arena-only pairing intent. */
export interface JoinOptions {
  pairMeAsap?: boolean;
}

export interface OnlineTournamentProvider {
  /** Public read of the external tournament. No token, no scope. */
  getStatus(ref: ParticipationRef): Promise<ExternalTournamentStatus | null>;
  /** The player's own join, with the player's own token. */
  join(ref: ParticipationRef, accessToken: string, options?: JoinOptions): Promise<JoinOutcome>;
  /** The player's own withdrawal, with the player's own token. */
  withdraw(ref: ParticipationRef, accessToken: string): Promise<JoinOutcome>;

  /**
   * Is this player in the external tournament, according to Lichess?
   * `null` means "couldn't check" — callers must preserve the known state.
   */
  getParticipantState(
    ref: ParticipationRef,
    username: string,
    phase: ExternalTournamentPhase,
  ): Promise<boolean | null>;
}

/* -------------------------------------------------------------------------- */
/* Lichess implementation                                                      */
/* -------------------------------------------------------------------------- */

function phaseOf(payload: Record<string, unknown>, format: LobbyFormat): ExternalTournamentPhase {
  if (format === "swiss") {
    const status = payload["status"];
    if (status === "finished") return "finished";
    if (status === "started") return "started";
    if (status === "created") return "created";
    return "unknown";
  }
  if (payload["isFinished"] === true) return "finished";
  if (payload["isStarted"] === true) return "started";
  if (payload["status"] === 30) return "finished";
  if (payload["status"] === 20) return "started";
  if (payload["status"] === 10) return "created";
  return "created";
}

function timeControlOf(payload: Record<string, unknown>, format: LobbyFormat): string | null {
  const clock = payload["clock"];
  if (!clock || typeof clock !== "object") return null;
  const record = clock as Record<string, unknown>;
  // Arena reports minutes in `limit` as seconds too; both formats use seconds.
  const limit = typeof record["limit"] === "number" ? record["limit"] : null;
  const increment = typeof record["increment"] === "number" ? record["increment"] : null;
  if (limit === null) return null;
  const minutes = limit >= 60 ? Math.round(limit / 60) : limit / 60;
  void format;
  return `${minutes}+${increment ?? 0}`;
}

function startsAtOf(payload: Record<string, unknown>): string | null {
  const value = payload["startsAt"];
  if (typeof value === "string") return value;
  if (typeof value === "number") return new Date(value).toISOString();
  return null;
}

export const lichessOnlineProvider: OnlineTournamentProvider = {
  async getStatus(ref) {
    const paths = lichessLobbyPaths(ref.format, ref.externalId);
    const response = await request(paths.status, { headers: { accept: "application/json" } });
    if (!response || !response.ok) return null;
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!payload) return null;

    const name =
      typeof payload["fullName"] === "string"
        ? (payload["fullName"] as string)
        : typeof payload["name"] === "string"
          ? (payload["name"] as string)
          : null;

    return {
      externalId: ref.externalId,
      format: ref.format,
      name,
      phase: phaseOf(payload, ref.format),
      players:
        typeof payload["nbPlayers"] === "number"
          ? (payload["nbPlayers"] as number)
          : typeof payload["nbPlayers"] === "string"
            ? Number(payload["nbPlayers"])
            : null,
      startsAt: startsAtOf(payload),
      timeControl: timeControlOf(payload, ref.format),
      rounds: typeof payload["nbRounds"] === "number" ? (payload["nbRounds"] as number) : null,
      durationMinutes:
        typeof payload["minutes"] === "number" ? (payload["minutes"] as number) : null,
      url: lichessTournamentUrl(ref.format, ref.externalId),
    };
  },

  /**
   * The player's own join.
   *
   * `pairMeAsap` is sent only when the caller asks for it — the renewal path,
   * which runs exclusively on a *started* Arena. A plain pre-start
   * registration posts an empty body, which is the documented shape for
   * simply entering an Arena. Swiss never sends the parameter.
   */
  async join(ref, accessToken, options) {
    return act(
      lichessLobbyPaths(ref.format, ref.externalId).join,
      accessToken,
      joinBodyParams(ref.format, { pairMeAsap: options?.pairMeAsap === true }),
    );
  },

  async withdraw(ref, accessToken) {
    return act(lichessLobbyPaths(ref.format, ref.externalId).withdraw, accessToken);
  },

  async getParticipantState(ref, username, phase) {
    const paths = lichessLobbyPaths(ref.format, ref.externalId);
    const response = await request(paths.results, {
      headers: { accept: "application/x-ndjson" },
    });
    if (!response || !response.ok) return null;
    const body = await response.text().catch(() => null);
    if (body === null) return null;

    const wanted = username.trim().toLowerCase();
    let lines = 0;
    for (const line of body.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (++lines > MAX_RESULT_LINES) break;
      try {
        const row = JSON.parse(trimmed) as { username?: unknown; user?: unknown };
        const direct = typeof row.username === "string" ? row.username : null;
        const nested =
          row.user && typeof row.user === "object"
            ? ((row.user as { name?: unknown; id?: unknown }).name ??
              (row.user as { id?: unknown }).id)
            : null;
        const name = direct ?? (typeof nested === "string" ? nested : null);
        if (name && name.trim().toLowerCase() === wanted) return true;
      } catch {
        // A truncated trailing chunk is not a participation signal.
      }
    }

    // Before the first pairing, Lichess reports no results even for players who
    // are already in. "Absent" is only an answer once the event has started.
    return absenceIsConclusive(phase) ? false : null;
  },
};

async function act(
  path: string,
  accessToken: string,
  body: URLSearchParams = new URLSearchParams(),
): Promise<JoinOutcome> {
  const response = await request(path, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!response)
    return { ok: false, reason: "provider_unavailable", status: 502, providerError: null };

  const raw = await response.text().catch(() => "");
  const message = errorMessageOf(raw);
  const providerError = sanitizeProviderError(message ?? raw);

  if (response.ok) {
    // Lichess answers 200 with `{ ok: true }` or `{ error: ... }`.
    if (message === null) return { ok: true };
    // "You're already in" is a successful end state, not a refusal.
    if (isAlreadyJoinedError(message)) return { ok: true, alreadyJoined: true };
    return { ok: false, reason: joinFailureFrom(400, message), status: 400, providerError };
  }
  if (isAlreadyJoinedError(message)) return { ok: true, alreadyJoined: true };
  return {
    ok: false,
    reason: joinFailureFrom(response.status, message),
    status: response.status,
    providerError,
  };
}

/** Pulls Lichess' `error` field out of a body without trusting its shape. */
function errorMessageOf(raw: string): string | null {
  if (!raw.trim()) return null;
  try {
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const error = payload["error"];
    if (typeof error === "string") return error;
    if (error && typeof error === "object") return JSON.stringify(error);
    return null;
  } catch {
    return raw;
  }
}

/** Guard used by handlers that must have a provider for a given record. */
export function providerFor(provider: string): OnlineTournamentProvider {
  if (provider !== "lichess") {
    throw serverError("This online tournament uses a provider we don't support yet.", 400);
  }
  return lichessOnlineProvider;
}
