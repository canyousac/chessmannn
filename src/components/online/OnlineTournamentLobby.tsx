// Online Tournaments, Phase 5 — the player's lobby.
//
// One screen, read top to bottom:
//   Lichess account → Eligibility → Permission → Tournament → Your status
//
// The browser never sees a token, an endpoint or a provider payload: it calls
// the lobby server functions and renders the small safe view they return. No
// polling — the lobby reads when it is opened and after an action.

import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { OnlineEligibilityCard } from "@/components/online/OnlineEligibilityCard";
import { useArenaPairingRenewal } from "@/hooks/useArenaPairingRenewal";
import { autoEnterStorageKey, shouldAutoEnterGame } from "@/lib/online/pairing";
import { StartCountdown } from "@/components/online/Countdowns";
import { LICHESS_MESSAGES } from "@/lib/lichess/oauth";
import { FORMAT_LABELS } from "@/lib/lichess/provisioning";
import {
  LOBBY_MESSAGES,
  PERMISSION_SECTION,
  PHASE_LABELS,
  TOURNAMENT_SECTION_WAITING,
  WAITING_DESCRIPTIONS,
  WAITING_LABELS,
  waitingStage,
} from "@/lib/online/participation";

import { startLichessConnection } from "@/services/lichess/lichess.functions";
import {
  getOnlineLobby,
  joinOnlineTournament,
  startOnlinePlayAuthorization,
  withdrawFromOnlineTournament,
} from "@/services/online/onlineLobby.functions";
import { getLiveGame } from "@/services/online/boardGame.functions";
import { getOnlineResults } from "@/services/online/resultSync.functions";

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : LOBBY_MESSAGES.failed;
}

function Row({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string | null;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <span className="block font-medium">{label}</span>
        {hint ? <span className="type-footnote text-muted-foreground block">{hint}</span> : null}
      </div>
      <div className="shrink-0 text-right">{value}</div>
    </div>
  );
}

export function OnlineTournamentLobby({
  tournamentId,
  slug,
}: {
  tournamentId: string;
  /** Present on the lobby route: enables the link to the live game screen. */
  slug?: string;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const load = useServerFn(getOnlineLobby);
  const join = useServerFn(joinOnlineTournament);
  const withdraw = useServerFn(withdrawFromOnlineTournament);
  const loadResults = useServerFn(getOnlineResults);
  const authorizePlay = useServerFn(startOnlinePlayAuthorization);
  const connect = useServerFn(startLichessConnection);
  const loadGame = useServerFn(getLiveGame);

  const queryKey = ["online-lobby", tournamentId];
  const query = useQuery({
    queryKey,
    queryFn: () => load({ data: { tournamentId } }),
  });
  const gameQuery = useQuery({
    queryKey: ["live-game", tournamentId],
    queryFn: () => loadGame({ data: { tournamentId } }),
    enabled: query.data?.online === true && query.data.state === "joined",
  });

  /*
    Arena pairing renewal, driven from THIS screen.
  
    The player's promise is that they never have to open the Lichess site, so
    the pairing intent has to be kept alive from the lobby they are actually
    sitting on. Renewal used to be mounted only on the game screen, which
    could not be reached until a game already existed — the deadlock this fix
    removes. The existing hook and the existing server function are reused
    unchanged: one timer, one in-flight request, the server owns the cadence,
    the stop reasons and the pre-start behaviour (no pairing request is issued
    before the Arena starts).
  
    The gate is participation and the tournament permission (tournament:write),
    never the board permission: playing a game needs the board scope, keeping a
    pairing intent alive does not.
  */
  const lobby = query.data;
  const lobbyOnline = lobby?.online === true ? lobby : null;
  const currentGameId = gameQuery.data?.gameId ?? null;
  const renewalEnabled = Boolean(
    lobbyOnline &&
    lobbyOnline.format === "arena" &&
    lobbyOnline.state === "joined" &&
    lobbyOnline.playAuthorized &&
    (lobbyOnline.external?.phase ?? "unknown") !== "finished" &&
    !currentGameId,
  );

  useArenaPairingRenewal({
    tournamentId,
    enabled: renewalEnabled,
    restartKey: lobbyOnline?.external?.phase ?? "unknown",
    // Lichess paired the player: take them to the ChessManager game screen.
    // The screen resolves the game server-side; no Lichess URL, no refresh.
    // The effect below performs the (single) automatic navigation.
    onGameFound: () => void gameQuery.refetch(),
  });

  // Automatic entry: as soon as the server confirms the authenticated player's
  // own ongoing game, open the ChessManager game screen. No button, no game id
  // in the URL. Remembered per tab so the same game is never re-entered.
  useEffect(() => {
    if (!slug) return;
    const key = autoEnterStorageKey(tournamentId);
    let entered: string[] = [];
    try {
      entered = JSON.parse(sessionStorage.getItem(key) ?? "[]") as string[];
    } catch {
      entered = [];
    }
    if (!shouldAutoEnterGame(currentGameId, new Set(entered))) return;
    try {
      sessionStorage.setItem(key, JSON.stringify([...entered, currentGameId].slice(-20)));
    } catch {
      /* storage unavailable: still navigate once */
    }
    void navigate({ to: "/tournaments/$slug/game", params: { slug } });
  }, [slug, tournamentId, currentGameId, navigate]);

  // Phase 9D: the player's own games/rank from the synced cache. Same query key
  // as the results panel on this page, so no extra request and no polling.
  const myUsername = lobbyOnline?.lichessUsername?.toLowerCase() ?? null;
  const resultsQuery = useQuery({
    queryKey: ["online-results", tournamentId],
    queryFn: () => loadResults({ data: { tournamentId } }),
    enabled: Boolean(lobbyOnline && lobbyOnline.state === "joined" && myUsername),
  });
  const myResult = (() => {
    const r = resultsQuery.data;
    if (!r?.linked || !myUsername) return null;
    const mine = (u: string | null) => (u ?? "").toLowerCase() === myUsername;
    const gamesPlayed = r.games.filter(
      (g) => (mine(g.white) || mine(g.black)) && g.outcome !== "pending" && g.outcome !== "void",
    ).length;
    const standing = r.standings.find((s) => s.username.toLowerCase() === myUsername) ?? null;
    return { gamesPlayed, standing, final: r.resultsFinal };
  })();

  const refresh = () => {
    void qc.invalidateQueries({ queryKey });
    void qc.invalidateQueries({ queryKey: ["online-eligibility"] });
  };

  const joinMut = useMutation({
    mutationFn: () => join({ data: { tournamentId } }),
    onSuccess: (result) => {
      toast.success(result.message);
      refresh();
    },
    onError: (error) => {
      toast.error(messageOf(error));
      refresh();
    },
  });

  const withdrawMut = useMutation({
    mutationFn: () => withdraw({ data: { tournamentId } }),
    onSuccess: (result) => {
      toast.success(result.message);
      refresh();
    },
    onError: (error) => {
      toast.error(messageOf(error));
      refresh();
    },
  });

  if (query.isPending) {
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-9 w-36" />
        </CardContent>
      </Card>
    );
  }

  const view = query.data;
  if (!view) {
    return (
      <Card>
        <CardContent className="p-5">
          <p className="type-footnote text-muted-foreground">
            We couldn&apos;t load this online tournament. Please refresh and try again.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (!view.online) {
    return (
      <Card>
        <CardContent className="p-5">
          <p className="type-footnote text-muted-foreground">
            This tournament is played over the board, so there is no online lobby.
          </p>
        </CardContent>
      </Card>
    );
  }

  const assignedGame = gameQuery.data?.gameId ?? null;
  const stage = waitingStage(
    view.external?.phase ?? "unknown",
    Boolean(assignedGame),
    myResult?.gamesPlayed ?? 0,
  );

  const onArenaStart = () => void query.refetch();

  const startConnect = async () => {
    try {
      const { authorizeUrl } = await connect({ data: { purpose: "identity" as const } });
      window.location.assign(authorizeUrl);
    } catch {
      toast.error(LICHESS_MESSAGES.startFailed);
    }
  };

  const startPermission = async () => {
    try {
      const { authorizeUrl } = await authorizePlay({ data: { tournamentId } });
      window.location.assign(authorizeUrl);
    } catch {
      toast.error(LICHESS_MESSAGES.startFailed);
    }
  };

  const busy = joinMut.isPending || withdrawMut.isPending;

  const primary = (() => {
    switch (view.action) {
      case "connect":
        return (
          <Button size="sm" onClick={() => void startConnect()}>
            {view.actionLabel}
          </Button>
        );
      // The Authorize control lives in the Permission section above, so the
      // summary row does not repeat it.
      case "authorize":
        return null;

      case "join":
        return (
          <Button size="sm" disabled={busy} onClick={() => joinMut.mutate()}>
            {joinMut.isPending ? "Joining…" : view.actionLabel}
          </Button>
        );
      case "withdraw":
        return (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => withdrawMut.mutate()}>
            {withdrawMut.isPending ? "Withdrawing…" : view.actionLabel}
          </Button>
        );
      default:
        return null;
    }
  })();

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="divide-hairline divide-y p-5">
          <Row
            label="Lichess account"
            value={
              view.connected ? (
                <Badge variant="secondary">✓ {view.lichessUsername}</Badge>
              ) : (
                <span className="type-footnote text-muted-foreground">Not connected</span>
              )
            }
          />
          <Row
            label="Tournament eligibility"
            value={
              view.eligible ? (
                <Badge variant="secondary">✓ Ready</Badge>
              ) : (
                <span className="type-footnote text-muted-foreground">Not ready</span>
              )
            }
            hint={
              view.format === "swiss"
                ? "Swiss tournaments are played inside the ChessManager Lichess team."
                : null
            }
          />
          {/*
            Permission is an authorization on the player's OWN Lichess account.
            It is offered here as soon as the account is connected and eligible,
            with no external tournament required — that sequencing deadlock was
            the Phase 5 blocker.
          */}
          <Row
            label={PERMISSION_SECTION.label}
            value={
              view.playAuthorized ? (
                <Badge variant="secondary">{PERMISSION_SECTION.allowed}</Badge>
              ) : view.connected && view.eligible ? (
                <Button size="sm" onClick={() => void startPermission()}>
                  {PERMISSION_SECTION.action}
                </Button>
              ) : (
                <span className="type-footnote text-muted-foreground">
                  {PERMISSION_SECTION.missing}
                </span>
              )
            }
            hint={PERMISSION_SECTION.hint}
          />
          <Row
            label="Tournament"
            value={
              view.external ? (
                <div className="space-y-1">
                  <span className="block font-medium">
                    {view.external.name ?? view.tournamentName}
                  </span>
                  <span className="type-footnote text-muted-foreground block">
                    {FORMAT_LABELS[view.format]} · {PHASE_LABELS[view.external.phase]}
                    {view.external.timeControl ? ` · ${view.external.timeControl}` : ""}
                    {typeof view.external.players === "number"
                      ? ` · ${view.external.players} players`
                      : ""}
                  </span>
                  <a
                    className="type-footnote underline"
                    href={view.external.url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Open on Lichess
                  </a>
                </div>
              ) : (
                <span className="type-footnote text-muted-foreground">Not open yet</span>
              )
            }
            hint={view.external ? null : TOURNAMENT_SECTION_WAITING}
          />

          {view.external ? (
            <div className="pt-4">
              <StartCountdown
                phase={view.external.phase}
                startsAt={view.external.startsAt}
                onStart={onArenaStart}
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
            <div className="min-w-0 space-y-1">
              <span className="block font-medium">{view.label}</span>
              <span className="type-footnote text-muted-foreground block">{view.description}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* Honest waiting semantics: registered-but-not-started, in the
                  Arena waiting for an opponent, or a real discovered game. */}
              {view.state === "joined" ? (
                <div className="min-w-0 text-right">
                  <span className="block font-medium">{WAITING_LABELS[stage]}</span>
                  <span className="type-footnote text-muted-foreground block">
                    {WAITING_DESCRIPTIONS[stage]}
                  </span>
                  {stage === "finished" && myResult?.standing ? (
                    <span className="type-footnote block font-medium">
                      {myResult.final ? "Final result" : "Current result"}: #
                      {myResult.standing.rank}
                      {" · "}
                      {myResult.standing.score} {view.format === "swiss" ? "points" : "score"}
                    </span>
                  ) : null}
                </div>
              ) : null}
              {primary}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Swiss eligibility keeps its own Phase 4 control — one path, reused. */}
      {view.action === "eligibility" ? (
        <Card>
          <CardContent className="p-5">
            <OnlineEligibilityCard format={view.format} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
