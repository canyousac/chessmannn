// Online Tournaments, Phase 4 — server-only Lichess team provider.
//
// `*.server.ts` never reaches a client bundle, so the access token only ever
// exists inside these call frames. Nothing here is logged: not the token, not
// the Authorization header, not the raw provider body.
//
// Only official, documented endpoints are used (spec version 2.0.174):
//   GET  /api/team/{teamId}          public team info (`open`, `nbMembers`)
//   GET  /api/team/of/{username}     membership list for one player (now auth-gated)
//   GET  /api/team/{teamId}/users    public NDJSON team roster (fallback)
//   POST /team/{teamId}/join         scope team:write, AUTHENTICATED USER ONLY
//
// There is deliberately no "add this player to the team" call, because Lichess
// does not offer one: a leader can accept a request or kick, never enroll
// someone. Membership is always the player's own authorized action.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { serverError } from "@/lib/server-error";
import { getServiceRoleKey } from "@/integrations/supabase/client.server";
import { createRateLimitGate } from "@/lib/online/rate-limit";
import {
  describeTeamJoinFailure,
  teamJoinFailureReason,
  type LichessTeamMembershipStatus,
  type TeamJoinFailureReason,
} from "@/lib/lichess/enrollment";

const LICHESS_ORIGIN = "https://lichess.org";
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * The ChessManager Lichess team. Same deployment setting Phase 3 uses to gate
 * Swiss creation, because it is the same team: Lichess requires the Swiss
 * event and its players to belong to one team.
 */
export function chessManagerTeamId(): string | null {
  return process.env["LICHESS_SWISS_TEAM_ID"]?.trim() || null;
}

/** Default join message, used only when the team screens admissions. */
export const TEAM_JOIN_MESSAGE =
  "Joining to play ChessManager online tournaments organised for my academy.";

function adminClient(): SupabaseClient {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const serviceRoleKey = getServiceRoleKey();
  if (!url || !serviceRoleKey) {
    throw serverError("Lichess team enrollment is not configured on this server.", 503);
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/* -------------------------------------------------------------------------- */
/* Request sequencing and 429 back-off                                         */
/* -------------------------------------------------------------------------- */

// Lichess asks API consumers to make one request at a time and to wait a full
// minute after a 429 (https://lichess.org/page/api-tips). Team reads fan out
// from reconciliation, so they are serialized through a single promise chain
// and share the documented back-off gate.
let queue: Promise<unknown> = Promise.resolve();

function sequence<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

const rateLimitGate = createRateLimitGate();

/** Test seam — clears the team cooldown. */
export function resetTeamRateLimit(): void {
  rateLimitGate.reset();
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  return sequence(async () => {
    // Refuse locally during the documented cooldown: the caller sees the same
    // 429 it would have seen, without a request reaching Lichess.
    if (rateLimitGate.isCoolingDown()) return new Response(null, { status: 429 });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${LICHESS_ORIGIN}${path}`, {
        ...init,
        signal: controller.signal,
      });
      rateLimitGate.noteStatus(response.status);
      return response;
    } catch {
      throw serverError(describeTeamJoinFailure("provider_unavailable"), 502);
    } finally {
      clearTimeout(timer);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Reads (public, no scope, no token)                                          */
/* -------------------------------------------------------------------------- */

export interface LichessTeamSummary {
  id: string;
  name: string;
  open: boolean;
  members: number;
}

/** `GET /api/team/{teamId}` — public. Used to know whether joining is open. */
export async function fetchTeamSummary(teamId: string): Promise<LichessTeamSummary | null> {
  const response = await request(`/api/team/${encodeURIComponent(teamId)}`, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as Record<string, unknown>;
  const id = typeof payload["id"] === "string" ? payload["id"] : teamId;
  return {
    id,
    name: typeof payload["name"] === "string" ? payload["name"] : id,
    open: payload["open"] === true,
    members: typeof payload["nbMembers"] === "number" ? payload["nbMembers"] : 0,
  };
}

/**
 * `GET /api/team/of/{username}` — public list of a player's teams.
 *
 * This is the reconciliation source of truth: ChessManager never assumes
 * membership, it reads it back from Lichess.
 */
export async function fetchTeamIdsOfUser(username: string): Promise<string[] | null> {
  const response = await request(`/api/team/of/${encodeURIComponent(username)}`, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload)) return [];
  return payload
    .map((team) =>
      team && typeof team === "object" && typeof (team as { id?: unknown }).id === "string"
        ? ((team as { id: string }).id as string)
        : null,
    )
    .filter((id): id is string => Boolean(id));
}

/**
 * `GET /api/team/{teamId}/users` — public NDJSON stream of the team roster.
 *
 * Fallback source of truth. `/api/team/of/{username}` was documented as public
 * but now answers "Missing authorization header" for anonymous callers, which
 * made reconciliation silently give up (`null`) and never record an existing
 * membership. The roster stream is still public, so membership can always be
 * confirmed without a token.
 */
export async function fetchTeamMemberIds(teamId: string): Promise<string[] | null> {
  const response = await request(`/api/team/${encodeURIComponent(teamId)}/users`, {
    headers: { accept: "application/x-ndjson" },
  });
  if (!response.ok) return null;
  const body = await response.text();
  const ids: string[] = [];
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const row = JSON.parse(trimmed) as { id?: unknown; username?: unknown };
      const id =
        typeof row.id === "string"
          ? row.id
          : typeof row.username === "string"
            ? row.username
            : null;
      if (id) ids.push(id);
    } catch {
      // A truncated trailing chunk is not a membership signal; skip it.
    }
  }
  return ids;
}

/**
 * Is this player a member of this team, according to Lichess?
 *
 * Tries the per-player team list first, then the public team roster. Returns
 * `null` only when Lichess answered neither question, so callers can tell
 * "not a member" apart from "could not check".
 */
export async function isTeamMemberOnLichess(
  username: string,
  teamId: string,
): Promise<boolean | null> {
  const normalized = username.trim().toLowerCase();
  const teams = await fetchTeamIdsOfUser(username);
  if (teams) return teams.some((id) => id.toLowerCase() === teamId.trim().toLowerCase());
  const members = await fetchTeamMemberIds(teamId);
  if (members) return members.some((id) => id.toLowerCase() === normalized);
  return null;
}

/* -------------------------------------------------------------------------- */
/* Join (the player's own authorized action)                                   */
/* -------------------------------------------------------------------------- */

/**
 * `POST /team/{teamId}/join` with the PLAYER's token (scope `team:write`).
 *
 * Returns `accepted` when Lichess took the request. Whether that means instant
 * membership or a pending admission is decided by reading membership back, not
 * by trusting this response.
 */
export async function joinTeamAsUser(input: {
  accessToken: string;
  teamId: string;
  message?: string;
}): Promise<{ accepted: true } | { accepted: false; reason: TeamJoinFailureReason }> {
  const body = new URLSearchParams();
  if (input.message) body.set("message", input.message);
  const response = await request(`/team/${encodeURIComponent(input.teamId)}/join`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.accessToken}`,
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (response.ok) return { accepted: true };
  return { accepted: false, reason: teamJoinFailureReason(response.status) };
}

/* -------------------------------------------------------------------------- */
/* Local synchronization record                                               */
/* -------------------------------------------------------------------------- */

export interface TeamMembershipRecord {
  status: LichessTeamMembershipStatus;
  failureReason: TeamJoinFailureReason | null;
  lastVerifiedAt: string | null;
}

/**
 * Writes the eligibility/synchronization record. Service role, because a
 * browser must never be able to declare itself eligible. One row per
 * (profile, team) — a repeated attempt updates, it does not stack.
 */
export async function saveTeamMembership(input: {
  profileId: string;
  teamId: string;
  status: LichessTeamMembershipStatus;
  failureReason?: TeamJoinFailureReason | null;
  verified?: boolean;
}): Promise<void> {
  const supabase = adminClient();
  const now = new Date().toISOString();
  const { error } = await supabase.from("lichess_team_memberships").upsert(
    {
      profile_id: input.profileId,
      team_id: input.teamId,
      status: input.status,
      failure_reason: input.failureReason ?? null,
      last_verified_at: input.verified ? now : null,
      requested_at: now,
      updated_at: now,
    },
    { onConflict: "profile_id,team_id" },
  );
  if (error) throw serverError("We couldn't save your tournament eligibility.", 503);
}
