// Online Tournaments, Phase 3 — server-only Lichess tournament provider.
//
// `*.server.ts` never reaches a client bundle, so the access token only ever
// exists inside this module's call frames. Nothing here is logged: not the
// token, not the Authorization header, not the raw provider body.
//
// Lichess asks API consumers to make one request at a time and to back off
// after HTTP 429 (https://lichess.org/page/api-tips), so every call in this
// process is serialized through a single promise chain and a 429 is surfaced
// as a retry-later error rather than being hammered.

import { serverError } from "@/lib/server-error";
import { createRateLimitGate } from "@/lib/online/rate-limit";
import {
  buildArenaCreateBody,
  buildSwissCreateBody,
  describeArenaDurationProblem,
  describeLichessFailure,
  isAuthorizationFailureStatus,
  lichessTournamentUrl,
  type ArenaCreateInput,
  type ProvisionableFormat,
  type SwissCreateInput,
} from "@/lib/lichess/provisioning";

/**
 * Shared 429 back-off (https://lichess.org/page/api-tips): after a 429 Lichess
 * asks for a full minute of silence. Creation is a single, deliberate action,
 * so the gate refuses locally instead of retrying automatically.
 */
const rateLimitGate = createRateLimitGate();

/** Test seam — clears the creation cooldown. */
export function resetTournamentRateLimit(): void {
  rateLimitGate.reset();
}

const LICHESS_API = "https://lichess.org/api";
const REQUEST_TIMEOUT_MS = 15_000;

/** Optional team whose leader token may create Swiss events. Unset = Swiss off. */
export function lichessSwissTeamId(): string | null {
  const value = process.env["LICHESS_SWISS_TEAM_ID"]?.trim();
  return value ? value : null;
}

/* -------------------------------------------------------------------------- */
/* Request sequencing                                                          */
/* -------------------------------------------------------------------------- */

// One request at a time, per Lichess API tips. Serialization is per worker
// instance; the database claim (status = 'linking') is what protects against
// concurrency across instances.
let queue: Promise<unknown> = Promise.resolve();

function sequence<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/* -------------------------------------------------------------------------- */
/* Provider result                                                             */
/* -------------------------------------------------------------------------- */

export interface CreatedLichessTournament {
  externalId: string;
  format: ProvisionableFormat;
  url: string;
  /** Non-authoritative echo kept for the integration record. Never secrets. */
  metadata: Record<string, unknown>;
}

function extractId(payload: unknown): string {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const direct = record["id"];
    if (typeof direct === "string" && direct) return direct;
    const nested = record["tournament"];
    if (nested && typeof nested === "object") {
      const inner = (nested as Record<string, unknown>)["id"];
      if (typeof inner === "string" && inner) return inner;
    }
  }
  return "";
}

async function postForm(
  path: string,
  token: string,
  body: Record<string, string>,
): Promise<unknown> {
  return sequence(async () => {
    // Documented back-off: while the cooldown runs, refuse locally. No fetch
    // is issued and no automatic retry is attempted.
    if (rateLimitGate.isCoolingDown()) {
      throw serverError(describeLichessFailure(429), 429);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(`${LICHESS_API}${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(body),
        signal: controller.signal,
      });
    } catch {
      // Network failure or timeout. We cannot know whether Lichess created
      // anything, so the caller must NOT retry blindly — it reports failure.
      throw serverError(
        "We couldn't reach Lichess. Check the tournament on Lichess before trying again.",
        502,
      );
    } finally {
      clearTimeout(timer);
    }

    rateLimitGate.noteStatus(response.status);

    if (!response.ok) {
      // Read and discard the body: it can contain provider detail we do not
      // surface. Only the status shapes the user-facing message.
      await response.text().catch(() => "");
      // 401/403 keep their status so the caller can flag the authorization as
      // needing a fresh grant; every other status is a plain provider failure.
      const status =
        response.status === 429 || isAuthorizationFailureStatus(response.status)
          ? response.status
          : 502;
      throw serverError(describeLichessFailure(response.status), status);
    }

    return (await response.json().catch(() => null)) as unknown;
  });
}

/* -------------------------------------------------------------------------- */
/* Creation                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Creates an Arena tournament — `POST /api/tournament`.
 * Any Lichess account holding `tournament:write` may do this; no team needed.
 */
export async function createArenaTournament(
  token: string,
  input: ArenaCreateInput,
): Promise<CreatedLichessTournament> {
  // Lichess enforces 3 <= (minutes * 60) / (96*clockTime + 48*clockIncrement + 15)
  // <= 150. Check it here so an invalid combination is rejected locally with a
  // useful reason instead of coming back as an opaque provider 400.
  const problem = describeArenaDurationProblem(input, input.minutes);
  if (problem) throw serverError(problem, 400);

  const payload = await postForm("/tournament", token, buildArenaCreateBody(input));
  const externalId = extractId(payload);
  if (!externalId) {
    throw serverError("Lichess did not confirm the new tournament. Please check Lichess.", 502);
  }
  return {
    externalId,
    format: "arena",
    url: lichessTournamentUrl("arena", externalId),
    metadata: {
      url: lichessTournamentUrl("arena", externalId),
      clockTime: input.clockTime,
      clockIncrement: input.clockIncrement,
      minutes: input.minutes,
      rated: input.rated,
      provisioning_note: "Arena provisioning smoke test (Phase 3). Not the final format decision.",
    },
  };
}

/**
 * Creates a Swiss tournament — `POST /api/swiss/new/{teamId}`.
 * Lichess restricts this to leaders of `teamId` (https://lichess.org/swiss),
 * so the caller must have established the team and a `team:lead` grant first.
 */
export async function createSwissTournament(
  token: string,
  teamId: string,
  input: SwissCreateInput,
): Promise<CreatedLichessTournament> {
  const payload = await postForm(
    `/swiss/new/${encodeURIComponent(teamId)}`,
    token,
    buildSwissCreateBody(input),
  );
  const externalId = extractId(payload);
  if (!externalId) {
    throw serverError("Lichess did not confirm the new tournament. Please check Lichess.", 502);
  }
  return {
    externalId,
    format: "swiss",
    url: lichessTournamentUrl("swiss", externalId),
    metadata: {
      url: lichessTournamentUrl("swiss", externalId),
      teamId,
      clockLimit: input.clockLimit,
      clockIncrement: input.clockIncrement,
      nbRounds: input.nbRounds,
      rated: input.rated,
    },
  };
}
