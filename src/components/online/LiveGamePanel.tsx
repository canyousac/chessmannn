// Online Tournaments, Phase 6 — the ChessManager game screen.
//
// A ChessManager experience, not a Lichess one: our own header, our own board
// and pieces, our own player cards, mobile-first. Lichess is the chess
// infrastructure behind it and nothing more — no embedded Lichess page, no
// copied layout, and the player is never sent to lichess.org to play.
//
// The browser never sees a Lichess token and never supplies a game id: the
// current game is resolved server-side from the caller's own account, and the
// live position arrives on the single authenticated ND-JSON stream relay. No
// polling, no Realtime channel.
//
// Arena continuation: when a game finishes, the pairing intent is re-armed
// automatically and the next game opens here — the player never goes back to
// Lichess to press Join.

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RotateCw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ChessBoardView } from "@/components/online/ChessBoardView";
import { LiveClock } from "@/components/online/LiveClock";
import { FirstMoveCountdown } from "@/components/online/Countdowns";
import { MoveList } from "@/components/online/MoveList";
import { useArenaPairingRenewal } from "@/hooks/useArenaPairingRenewal";
import { useLiveGameStream } from "@/hooks/useLiveGameStream";
import { PAIRING_LABELS, describePairingStop } from "@/lib/online/pairing";
import { LICHESS_MESSAGES } from "@/lib/lichess/oauth";
import { LatencyDiagnostics } from "@/components/online/LatencyDiagnostics";
import {
  BOARD_COMPATIBILITY_LABELS,
  CONNECTION_LABELS,
  GAME_LABELS,
  GAME_MESSAGES,
  STREAM_DIAG_PARAM,
  appendSample,
  canMove,
  countMoves,
  describeResult,
  describeTermination,
  type BoardCompatibility,
  type ConnectionState,
  type GameSide,
  type LiveGameView,
  type MoveRequestSample,
} from "@/lib/online/board";
import {
  getLiveGame,
  resignLiveGame,
  respondToDraw,
  startBoardAuthorization,
  submitMove,
} from "@/services/online/boardGame.functions";

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : GAME_MESSAGES.unavailable;
}

function isCompatibilityWord(value: string): value is BoardCompatibility {
  return value in BOARD_COMPATIBILITY_LABELS;
}

/** Connection state as a quiet dot, never as an alarming banner. */
function ConnectionDot({ state, finished }: { state: ConnectionState; finished: boolean }) {
  const effectiveState = finished ? "closed" : state;
  const tone =
    effectiveState === "live" || effectiveState === "restored"
      ? "bg-success"
      : effectiveState === "connecting" ||
          effectiveState === "reconnecting" ||
          effectiveState === "disconnected"
        ? "bg-warning"
        : "bg-muted-foreground";
  return (
    <span
      className="type-footnote text-muted-foreground inline-flex items-center gap-1.5"
      role="status"
      aria-live="polite"
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", tone)} aria-hidden />
      {CONNECTION_LABELS[effectiveState]}
    </span>
  );
}

/** One player row: who they are, their colour, their clock. */
function PlayerRow({
  name,
  side,
  view,
  isYou,
}: {
  name: string;
  side: GameSide;
  view: LiveGameView | null;
  isYou: boolean;
}) {
  const onMove = Boolean(view && !view.finished && view.turn === side);
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-colors motion-reduce:transition-none",
        onMove ? "border-board-accent/60 bg-board-accent/5" : "border-border/70 bg-card",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={cn(
            "ring-border/70 h-4 w-4 shrink-0 rounded-full ring-1",
            side === "white" ? "bg-board-piece-light" : "bg-board-piece-dark",
          )}
          aria-hidden
        />
        <span className="min-w-0">
          <span className="block truncate font-medium">{name}</span>
          <span className="type-caption text-muted-foreground block capitalize">
            {side} · {onMove ? "to move" : "waiting"}
          </span>
        </span>
        {isYou ? (
          <span className="type-footnote text-muted-foreground">({GAME_LABELS.you})</span>
        ) : null}
      </div>
      <LiveClock view={view} side={side} className="text-lg" />
    </div>
  );
}

export function LiveGamePanel({
  tournamentId,
  tournamentName,
  currentRound,
  slug,
}: {
  tournamentId: string;
  tournamentName: string;
  currentRound: number;
  slug: string;
}) {
  const load = useServerFn(getLiveGame);
  const authorizeBoard = useServerFn(startBoardAuthorization);
  const move = useServerFn(submitMove);
  const resign = useServerFn(resignLiveGame);
  const draw = useServerFn(respondToDraw);

  const [pendingMove, setPendingMove] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [confirmAction, setConfirmAction] = useState<"resign" | "accept-draw" | null>(null);

  // Diagnostics are opt-in per visit (`?diag=1`) and are read once, after
  // hydration, so the server and the first client render agree.
  const [diagnose, setDiagnose] = useState(false);
  useEffect(() => {
    setDiagnose(new URLSearchParams(window.location.search).get(STREAM_DIAG_PARAM) === "1");
  }, []);
  const [requestSamples, setRequestSamples] = useState<MoveRequestSample[]>([]);
  // T0: the moment the player released the piece. A ref, not state, so timing
  // the move never causes a render of its own.
  const moveStartedAt = useRef<number | null>(null);

  const queryKey = ["live-game", tournamentId];
  const query = useQuery({
    queryKey,
    queryFn: () => load({ data: { tournamentId } }),
  });

  const handle = query.data;

  const stream = useLiveGameStream({
    tournamentId,
    gameId: handle?.gameId ?? null,
    myLichessId: handle?.lichessUserId ?? "",
    enabled: Boolean(handle?.gameId && handle.boardAuthorized),
    diagnose,
    retryKey,
  });

  const view = stream.view;
  const finished = Boolean(view?.finished);

  // Arena lifecycle: keep the pairing intent alive while genuinely waiting AND
  // again as soon as the current game is over. Previously renewal was tied to
  // "no game id yet", so it never restarted after game one and the player had
  // to go to Lichess — the behaviour this phase had to fix.
  //
  // `boardAuthorized` is deliberately NOT a condition here. Renewing the Arena
  // pairing intent needs `tournament:write`; `board:play` is only needed to
  // play the game once it exists. Gating renewal on the board scope created a
  // deadlock: no renewal without a game, and no game without renewal.
  const pairing = useArenaPairingRenewal({
    tournamentId,
    enabled: Boolean(handle && (!handle.gameId || finished)),
    // A finished game starts a brand new waiting cycle.
    restartKey: finished && handle?.gameId ? `after:${handle.gameId}` : "waiting",
    onGameFound: () => void query.refetch(),
  });

  // Once the game ends, ask the server for the next handle exactly once, so
  // the finished game id is released and the waiting screen takes over.
  const releasedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!finished || !handle?.gameId) return;
    if (releasedFor.current === handle.gameId) return;
    releasedFor.current = handle.gameId;
    const timer = setTimeout(() => void query.refetch(), 2_500);
    return () => clearTimeout(timer);
  }, [finished, handle?.gameId, query]);

  const moveMut = useMutation({
    mutationFn: async (uci: string) => {
      if (!handle?.gameId) throw new Error(GAME_MESSAGES.notPlaying);
      // T1: the request leaves the browser.
      const sentAt = Date.now();
      const result = await move({
        data: { tournamentId, gameId: handle.gameId, uci, diag: diagnose },
      });
      // T4: our server has Lichess's answer and has answered us.
      if (diagnose) {
        const answeredAt = Date.now();
        const startedAt = moveStartedAt.current;
        setRequestSamples((prev) =>
          appendSample(prev, {
            ply: countMoves(view?.moves ?? "") + 1,
            submitMs: startedAt === null ? 0 : sentAt - startedAt,
            roundTripMs: answeredAt - sentAt,
            sentAt,
            server: result.timings ?? null,
          }),
        );
      }
      return result;
    },
    // The stream carries the authoritative position, so a rejected or repeated
    // submission cannot desynchronise the board.
    onSettled: () => setPendingMove(null),
    onError: (error) => toast.error(messageOf(error)),
  });

  const resignMut = useMutation({
    mutationFn: () => {
      if (!handle?.gameId) throw new Error(GAME_MESSAGES.notPlaying);
      return resign({ data: { tournamentId, gameId: handle.gameId } });
    },
    onSuccess: (result) => {
      setConfirmAction(null);
      toast.success(result.message);
    },
    onError: (error) => toast.error(messageOf(error)),
  });

  const drawMut = useMutation({
    mutationFn: (accept: boolean) => {
      if (!handle?.gameId) throw new Error(GAME_MESSAGES.notPlaying);
      return draw({ data: { tournamentId, gameId: handle.gameId, accept } });
    },
    onSuccess: (result) => {
      setConfirmAction(null);
      toast.success(result.message);
    },
    onError: (error) => toast.error(messageOf(error)),
  });

  const startAuthorization = async () => {
    try {
      const { authorizeUrl } = await authorizeBoard({ data: { tournamentId } });
      window.location.assign(authorizeUrl);
    } catch {
      toast.error(LICHESS_MESSAGES.startFailed);
    }
  };

  const interactive = useMemo(
    () => canMove(view) && !moveMut.isPending && pendingMove === null,
    [view, moveMut.isPending, pendingMove],
  );

  if (query.isPending) {
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="aspect-square w-full max-w-md" />
        </CardContent>
      </Card>
    );
  }

  if (query.isError || !handle) {
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="type-footnote text-muted-foreground">
            {query.error ? messageOf(query.error) : GAME_MESSAGES.notPlaying}
          </p>
          <div className="flex flex-wrap gap-2">
            {query.isError ? (
              <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
                <RotateCw aria-hidden />
                {GAME_LABELS.tryAgain}
              </Button>
            ) : null}
            <Button size="sm" variant="outline" asChild>
              <Link to="/tournaments/$slug/lobby" params={{ slug }}>
                {GAME_LABELS.backToLobby}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // Playing is a separate Lichess permission from joining.
  if (!handle.boardAuthorized) {
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="font-medium">{GAME_LABELS.permission}</p>
          <p className="type-footnote text-muted-foreground">{GAME_LABELS.permissionHint}</p>
          <Button size="sm" onClick={() => void startAuthorization()}>
            {GAME_LABELS.authorize}
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Waiting screen: between games the player stays right here.
  if (!handle.gameId) {
    const justFinished = releasedFor.current !== null;
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="font-medium">
            {justFinished && pairing.active
              ? GAME_LABELS.preparingNext
              : pairing.active
                ? PAIRING_LABELS.searching
                : GAME_LABELS.waiting}
          </p>
          <p className="type-footnote text-muted-foreground">
            {pairing.active
              ? justFinished
                ? GAME_LABELS.preparingNextHint
                : PAIRING_LABELS.searchingHint
              : pairing.stoppedBecause
                ? describePairingStop(pairing.stoppedBecause)
                : GAME_LABELS.waitingHint}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
              Check again
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link to="/tournaments/$slug/lobby" params={{ slug }}>
                {GAME_LABELS.backToLobby}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const refusal = stream.refusal;
  const mySide: GameSide = view?.mySide ?? handle.color ?? "white";
  const theirSide: GameSide = mySide === "white" ? "black" : "white";
  const myName = handle.lichessUsername;
  const theirName = handle.opponent ?? "Opponent";
  const result = view && view.finished ? describeResult(view) : "";
  const opponentOfferedDraw = Boolean(
    view &&
    ((view.mySide === "white" && view.blackDrawOffer) ||
      (view.mySide === "black" && view.whiteDrawOffer)),
  );
  const anyActionPending = resignMut.isPending || drawMut.isPending;
  const turnLine = result
    ? result
    : view
      ? view.turn === view.mySide
        ? GAME_LABELS.yourTurn
        : GAME_LABELS.theirTurn
      : CONNECTION_LABELS[stream.connection];

  const actions = (
    <div className="flex flex-col gap-2 sm:flex-row">
      {opponentOfferedDraw ? (
        <>
          <Button
            size="sm"
            className="min-h-11 flex-1 sm:min-h-9"
            disabled={!view || view.finished || anyActionPending}
            onClick={() => setConfirmAction("accept-draw")}
          >
            {GAME_LABELS.acceptDraw}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 flex-1 sm:min-h-9"
            disabled={!view || view.finished || anyActionPending}
            loading={drawMut.isPending}
            onClick={() => drawMut.mutate(false)}
          >
            {GAME_LABELS.declineDraw}
          </Button>
        </>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 flex-1 sm:min-h-9"
          disabled={!view || view.finished || anyActionPending}
          loading={drawMut.isPending}
          onClick={() => drawMut.mutate(true)}
        >
          {GAME_LABELS.offerDraw}
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        className="mt-2 min-h-11 flex-1 text-destructive hover:text-destructive sm:mt-0 sm:min-h-9"
        disabled={!view || view.finished || anyActionPending}
        onClick={() => setConfirmAction("resign")}
      >
        <ShieldAlert aria-hidden />
        {GAME_LABELS.resign}
      </Button>
    </div>
  );

  return (
    <div className="space-y-3 pb-2">
      {/* ChessManager game header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display truncate text-base font-semibold">{GAME_LABELS.title}</p>
          <p className="type-footnote text-muted-foreground truncate">
            {currentRound > 0 ? `${GAME_LABELS.round} ${currentRound} · ` : ""}
            {handle.speed ? `${handle.speed} · ` : ""}
            {mySide === "white" ? GAME_LABELS.playingWhite : GAME_LABELS.playingBlack}
          </p>
        </div>
        <ConnectionDot state={stream.connection} finished={finished} />
      </div>

      <div
        className={cn(
          "rounded-lg border px-3 py-2",
          finished
            ? "border-border bg-muted/50"
            : view?.turn === view?.mySide
              ? "border-board-accent/60 bg-board-accent/5"
              : "border-border bg-muted/30",
        )}
        role="status"
        aria-live="polite"
      >
        <p className="type-label text-muted-foreground">{GAME_LABELS.gameStatus}</p>
        <p className="font-display text-base font-semibold">{turnLine}</p>
      </div>

      <FirstMoveCountdown view={view} />

      {refusal ? (
        <div
          className="border-destructive/40 bg-destructive/5 space-y-2 rounded-lg border p-3"
          role="alert"
        >
          <p className="type-footnote">
            {isCompatibilityWord(refusal)
              ? BOARD_COMPATIBILITY_LABELS[refusal]
              : GAME_LABELS.unavailable}
          </p>
          <Button size="sm" variant="outline" onClick={() => setRetryKey((value) => value + 1)}>
            <RotateCw aria-hidden />
            {GAME_LABELS.tryAgain}
          </Button>
        </div>
      ) : null}

      {/* Mobile: opponent on top, board, you below. Desktop: board + side panel. */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <div className="space-y-2">
          <PlayerRow name={theirName} side={theirSide} view={view} isYou={false} />
          <div className="mx-auto w-full max-w-[min(100%,34rem)]">
            <ChessBoardView
              moves={view?.moves ?? ""}
              initialFen={view?.initialFen ?? "startpos"}
              orientation={mySide}
              interactive={interactive}
              onMove={(uci) => {
                // T0: the player let go of the piece.
                moveStartedAt.current = Date.now();
                setPendingMove(uci);
                moveMut.mutate(uci);
              }}
            />
          </div>
          <PlayerRow name={myName} side={mySide} view={view} isYou />
          {opponentOfferedDraw ? (
            <p className="type-footnote text-muted-foreground">{GAME_LABELS.drawReceived}</p>
          ) : null}
          <div className="lg:hidden">{actions}</div>
        </div>

        <aside className="border-border/70 bg-card space-y-3 rounded-xl border p-3">
          <div className="hidden lg:block">{actions}</div>
          <div>
            <p className="type-footnote text-muted-foreground mb-1 font-medium">
              {GAME_LABELS.moves}
            </p>
            <div className="max-h-56 overflow-y-auto lg:max-h-80">
              <MoveList moves={view?.moves ?? ""} />
            </div>
          </div>
          {result && view ? (
            <section
              className="border-border space-y-1 border-t pt-3"
              aria-labelledby="game-result"
            >
              <p id="game-result" className="type-label text-muted-foreground">
                {GAME_LABELS.gameOver}
              </p>
              <p className="font-display text-lg font-semibold">{result}</p>
              <p className="type-footnote text-muted-foreground">
                {describeTermination(view.status)} · {view.white.name ?? "White"} vs{" "}
                {view.black.name ?? "Black"}
              </p>
              <p className="type-caption text-muted-foreground truncate">{tournamentName}</p>
            </section>
          ) : null}
          <Button size="sm" variant="ghost" className="w-full" asChild>
            <Link to="/tournaments/$slug/lobby" params={{ slug }}>
              {GAME_LABELS.backToLobby}
            </Link>
          </Button>
          {diagnose ? (
            <LatencyDiagnostics diagnostics={stream.diagnostics} requests={requestSamples} />
          ) : null}
        </aside>
      </div>
      <ConfirmDialog
        open={confirmAction === "resign"}
        onOpenChange={(open) => setConfirmAction(open ? "resign" : null)}
        title={GAME_LABELS.confirmResignTitle}
        description={GAME_LABELS.confirmResignDescription}
        confirmLabel={GAME_LABELS.confirmResign}
        tone="destructive"
        busy={resignMut.isPending}
        closeOnConfirm={false}
        onConfirm={() => resignMut.mutate()}
      />
      <ConfirmDialog
        open={confirmAction === "accept-draw"}
        onOpenChange={(open) => setConfirmAction(open ? "accept-draw" : null)}
        title={GAME_LABELS.confirmDrawTitle}
        description={GAME_LABELS.confirmDrawDescription}
        confirmLabel={GAME_LABELS.confirmDraw}
        busy={drawMut.isPending}
        closeOnConfirm={false}
        onConfirm={() => drawMut.mutate(true)}
      />
    </div>
  );
}
