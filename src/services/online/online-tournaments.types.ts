/**
 * Online Tournaments, Phase 2 — application model for tournament mode and the
 * external provider integration record.
 *
 * DATA MODEL ONLY. This module holds types, constrained value lists and Zod
 * schemas that mirror migration `20260878000000_online_tournament_mode.sql`.
 * It deliberately contains no provider client, no fetch call and no server
 * function: creating, starting or syncing an external tournament belongs to
 * Phase 3 and later.
 *
 * Tokens: none live here. The Lichess access token stays where Phase 1 put it
 * (`player_lichess_accounts.access_token_encrypted`, server-side only).
 */

/** How the games are played. `offline` is the historical default. */
export const TOURNAMENT_MODES = ["offline", "online"] as const;
export type TournamentMode = (typeof TOURNAMENT_MODES)[number];

export const TOURNAMENT_MODE_LABELS: Record<TournamentMode, string> = {
  offline: "Offline",
  online: "Online",
};

/** Extensible provider list; only Lichess is used today. */
export const ONLINE_PROVIDERS = ["lichess"] as const;
export type OnlineProvider = (typeof ONLINE_PROVIDERS)[number];

/** External tournament format. `unspecified` = nothing external exists yet. */
export const ONLINE_TOURNAMENT_FORMATS = ["unspecified", "swiss", "arena"] as const;
export type OnlineTournamentFormat = (typeof ONLINE_TOURNAMENT_FORMATS)[number];

/**
 * Lifecycle of the integration *record*, not of a remote tournament. Phase 2
 * can only ever produce `draft`; the remaining values exist so later phases
 * have somewhere honest to move to.
 */
export const ONLINE_INTEGRATION_STATUSES = [
  "draft",
  "linking",
  "linked",
  "failed",
  "detached",
] as const;
export type OnlineIntegrationStatus = (typeof ONLINE_INTEGRATION_STATUSES)[number];

/** Statuses that count as a live link (the "one active integration" rule). */
export function isActiveIntegrationStatus(status: OnlineIntegrationStatus): boolean {
  return status !== "detached";
}

/**
 * Row shape of `public.online_tournament_integrations`. `metadata` is
 * provider-shaped, non-authoritative detail (external URL, echoed settings,
 * last attempt) and never credentials.
 */
export interface OnlineTournamentIntegration {
  id: string;
  tournament_id: string;
  provider: OnlineProvider;
  /** The provider's identity for the external tournament; null until linked. */
  external_tournament_id: string | null;
  external_tournament_type: OnlineTournamentFormat;
  status: OnlineIntegrationStatus;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/** Columns a reader may select. There is no token column to omit. */
export const ONLINE_INTEGRATION_SELECT_COLS =
  "id, tournament_id, provider, external_tournament_id, external_tournament_type, status, metadata, created_at, updated_at";
