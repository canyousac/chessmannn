// Online Tournaments, Phase 6 — server-only join diagnostics.
//
// Lives in a `*.server.ts` module so it can never reach a client bundle, and is
// kept out of the lobby server functions so that file stays free of any logging
// at all. What it prints is deliberately narrow: the external tournament id, the
// format, the phase Lichess reported, the player count, the player's Lichess
// identity and the sanitized provider error — never a credential, never a
// request header, never a raw secret.

export interface JoinCorroboration {
  externalTournamentId: string;
  format: string;
  phase: string;
  players: number | null;
  registered: boolean | null;
}

export function reportJoinCorroboration(detail: JoinCorroboration): void {
  if (process.env["NODE_ENV"] === "production") return;
  console.info("[online] arena join corroboration", {
    ...detail,
    resultsLookup: "inconclusive_pre_start",
  });
}

export interface JoinFailureDiagnostic {
  tournamentId: string;
  externalTournamentId: string;
  format: string;
  phase: string;
  /** The Lichess username resolved server-side from the signed-in account. */
  lichessUsername: string;
  /** Lichess ids are the lowercased username; kept for support lookups. */
  lichessUserId: string;
  status: number;
  reason: string;
  /** Already sanitized by the provider: no credential, no header, no raw payload. */
  providerError: string | null;
  pairMeAsap: boolean;
}

/**
 * The one place a failed join is recorded. Always on (a production failure is
 * exactly the case that needs the evidence), and structurally unable to carry a
 * credential: every field is a primitive the caller resolved server-side.
 */
export function reportJoinFailure(detail: JoinFailureDiagnostic): void {
  console.error("[online] arena join refused", {
    at: new Date().toISOString(),
    tournamentId: detail.tournamentId,
    externalTournamentId: detail.externalTournamentId,
    format: detail.format,
    arenaPhase: detail.phase,
    lichessUsername: detail.lichessUsername,
    lichessUserId: detail.lichessUserId,
    httpStatus: detail.status,
    reason: detail.reason,
    providerError: detail.providerError,
    pairMeAsap: detail.pairMeAsap,
  });
}
