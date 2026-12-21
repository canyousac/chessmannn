import { useEffect, useMemo, useRef, useState } from "react";
import { logTechnicalError, toUserMessage } from "@/lib/errors/user-error";
import { toastError } from "@/lib/errors/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { RowActions } from "@/components/common/RowActions";
import { RoundOverview } from "./RoundOverview";
import { RoundCountdown } from "./RoundCountdown";
import { Check } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CenterSection } from "@/components/registration/center/CenterSection";
import { PanelError } from "@/components/common/PanelStates";
import {
  TournamentPairingsSkeleton,
  TournamentRoundsSkeleton,
} from "@/components/tournaments/TournamentSkeletons";

import { RoundsEmptyState } from "./RoundsEmptyState";
import { RoundStartDialog } from "./RoundStartDialog";
import { RoundGenerateDialog } from "./RoundGenerateDialog";
import { useClickLock } from "@/hooks/useClickLock";
import {
  cancelRoundAutoStart,
  reconcileRoundAutoStart,
  scheduleRoundStart,
  type RoundAutoStartState,
} from "@/services/round/auto-start.functions";
import { PairingsTable } from "./PairingsTable";
import { PairingEditorDialog } from "./PairingEditorDialog";
import { useCountdown } from "./RoundAutoCompletion";
import {
  cancelRoundAutoCompletion,
  reconcileRoundAutoCompletion,
} from "@/services/round/auto-completion.functions";
import { AUTO_COMPLETE_DELAY_MS } from "@/services/round/auto-completion";
import {
  completeRound,
  deleteRound,
  generateRound,
  getRoundEligibility,
  listRounds,
  publishRound,
  recordResult,
  savePairings,
  startRound,
  unlockResults,
} from "@/services/round/rounds.functions";
import { applyOptimisticResult, type RoundDetail } from "@/services/round/rounds.mappers";
import {
  canComplete,
  canEnterResults,
  canPublish,
  canStart,
  canUnlockResults,
  canUnpublish,
  isRoundLocked,
  isRoundFullyResulted,
  type ManualPairingInput,
  type ResultCode,
  ROUND_PHASE_LABELS,
} from "@/services/round/rounds.schema";
import { unpublishRound } from "@/services/round/rounds.functions";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import type { EnrolledPlayer } from "@/services/tournament/enrollment.functions";

interface Props {
  tournament: Tournament;
  enrollments: EnrolledPlayer[];
}

export function RoundsPanel({ tournament, enrollments }: Props) {
  const qc = useQueryClient();
  const list = useServerFn(listRounds);
  const generate = useServerFn(generateRound);
  const save = useServerFn(savePairings);
  const publish = useServerFn(publishRound);
  const unpublish = useServerFn(unpublishRound);
  const start = useServerFn(startRound);
  const complete = useServerFn(completeRound);
  const remove = useServerFn(deleteRound);
  const unlock = useServerFn(unlockResults);
  const setResult = useServerFn(recordResult);
  const reconcile = useServerFn(reconcileRoundAutoCompletion);
  const cancelAuto = useServerFn(cancelRoundAutoCompletion);
  const scheduleStart = useServerFn(scheduleRoundStart);
  const reconcileStart = useServerFn(reconcileRoundAutoStart);
  const cancelStart = useServerFn(cancelRoundAutoStart);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [publishTarget, setPublishTarget] = useState<RoundDetail | null>(null);
  const [startTarget, setStartTarget] = useState<RoundDetail | null>(null);
  const clickLock = useClickLock();
  const [deleteTarget, setDeleteTarget] = useState<RoundDetail | null>(null);
  const [unlockTarget, setUnlockTarget] = useState<RoundDetail | null>(null);
  // Per-board result state: a save on one board never blocks another board.
  const [pendingResults, setPendingResults] = useState<Record<string, boolean>>({});
  const [resultErrors, setResultErrors] = useState<Record<string, string>>({});
  // Phase 6.0 Sprint 5 — confirm the checked-in pool before pairing.
  const [generateTarget, setGenerateTarget] = useState<{
    round_number?: number;
    regenerate?: boolean;
  } | null>(null);

  const eligibility = useServerFn(getRoundEligibility);
  const eligibilityQuery = useQuery({
    queryKey: ["round-eligibility", tournament.id],
    queryFn: () => eligibility({ data: { tournament_id: tournament.id } }),
    enabled: generateTarget !== null,
  });

  const roundsQuery = useQuery({
    queryKey: ["rounds", tournament.id],
    queryFn: () => list({ data: { tournament_id: tournament.id } }),
  });
  const rounds: RoundDetail[] = useMemo(() => roundsQuery.data ?? [], [roundsQuery.data]);

  const selected = useMemo(
    () => rounds.find((r) => r.id === selectedId) ?? rounds.at(-1) ?? null,
    [rounds, selectedId],
  );

  const players = useMemo(
    () =>
      enrollments.filter((e) => e.is_active).map((e) => ({ id: e.player_id, name: e.player.name })),
    [enrollments],
  );

  const invalidate = () => {
    const rounds = qc.invalidateQueries({ queryKey: ["rounds", tournament.id] });
    qc.invalidateQueries({ queryKey: ["tournament", tournament.slug] });
    // Timer triggers have already committed when a mutation returns. Read them
    // alongside the round, not after a second round-list network round trip.
    qc.invalidateQueries({ queryKey: ["round-auto-start", tournament.id] });
    qc.invalidateQueries({ queryKey: ["round-auto-completion", tournament.id] });
    return rounds;
  };
  const fail = (e: unknown) => toastError(e, "Something went wrong");

  const [timerSpotlight, setTimerSpotlight] = useState(false);
  useEffect(() => {
    if (!timerSpotlight) return;
    const id = window.setTimeout(() => setTimerSpotlight(false), 3000);
    return () => window.clearTimeout(id);
  }, [timerSpotlight]);

  const generateMut = useMutation({
    mutationFn: (vars: { round_number?: number; regenerate?: boolean }) =>
      generate({
        data: {
          tournament_id: tournament.id,
          round_number: vars.round_number,
          regenerate: vars.regenerate ?? false,
        },
      }),
    onSuccess: (round) => {
      const refreshed = invalidate();
      setSelectedId(round.id);
      toast.success(`Round ${round.round_number} paired`);
      return refreshed;
    },
    onError: fail,
  });

  const saveMut = useMutation({
    mutationFn: (pairings: ManualPairingInput[]) => {
      if (!selected) throw new Error("Select a round first.");
      return save({ data: { round_id: selected.id, pairings, bye_player_id: null } });
    },
    onSuccess: () => {
      invalidate();
      setEditing(false);
      toast.success("Pairings updated");
    },
    onError: fail,
  });

  const publishMut = useMutation({
    mutationFn: (id: string) => publish({ data: { round_id: id } }),
    onSuccess: (_result, id) => {
      invalidate();
      const published = rounds.find((round) => round.id === id) ?? null;
      setPublishTarget(null);
      if (published)
        scheduleStartMut.mutate(
          { minutes: 10, target: published },
          { onSuccess: () => setTimerSpotlight(true) },
        );
      toast.success("Round published");
    },
    onError: fail,
  });

  const unpublishMut = useMutation({
    mutationFn: (id: string) => unpublish({ data: { round_id: id } }),
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ["round-auto-start", tournament.id] });
      toast.success("Publish undone — pairings are editable again");
    },
    onError: fail,
  });

  const startMut = useMutation({
    mutationFn: (id: string) => start({ data: { round_id: id } }),
    onSuccess: () => {
      const refreshed = invalidate();
      setStartTarget(null);
      qc.invalidateQueries({ queryKey: ["round-auto-start", tournament.id] });
      toast.success("Round started");
      return refreshed;
    },
    onError: fail,
  });

  const completeMut = useMutation({
    mutationFn: (id: string) => complete({ data: { round_id: id } }),
    onSuccess: () => {
      const refreshed = invalidate();
      qc.invalidateQueries({ queryKey: ["round-auto-completion", tournament.id] });
      toast.success("Round completed");
      return refreshed;
    },
    onError: fail,
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => remove({ data: { round_id: id } }),
    onSuccess: () => {
      invalidate();
      setSelectedId(null);
      toast.success("Round deleted");
    },
    onError: fail,
  });

  const unlockMut = useMutation({
    mutationFn: (id: string) => unlock({ data: { round_id: id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Results unlocked — corrections are now allowed");
    },
    onError: fail,
  });

  const roundsKey = ["rounds", tournament.id] as const;

  const boardNumberFor = (pairing_id: string) =>
    rounds.flatMap((r) => r.pairings).find((p) => p.id === pairing_id)?.board_number ?? null;

  const resultMut = useMutation({
    mutationFn: (vars: { pairing_id: string; result_code: ResultCode }) =>
      setResult({ data: vars }),
    // Optimistic: paint the board immediately, roll back on failure.
    onMutate: async (vars) => {
      setPendingResults((prev) => ({ ...prev, [vars.pairing_id]: true }));
      setResultErrors((prev) => {
        if (!prev[vars.pairing_id]) return prev;
        const next = { ...prev };
        delete next[vars.pairing_id];
        return next;
      });
      await qc.cancelQueries({ queryKey: roundsKey });
      const previous = qc.getQueryData<RoundDetail[]>(roundsKey);
      if (previous) {
        qc.setQueryData<RoundDetail[]>(
          roundsKey,
          applyOptimisticResult(previous, vars.pairing_id, vars.result_code),
        );
      }
      return { previous };
    },
    onError: (e, vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(roundsKey, ctx.previous);
      const board = boardNumberFor(vars.pairing_id);
      const detail = toUserMessage(e, "This result could not be saved. Please try again.");
      logTechnicalError("round.result", e);
      const message = board ? `Board ${board}: ${detail}` : detail;
      setResultErrors((prev) => ({ ...prev, [vars.pairing_id]: message }));
      toast.error(message);
    },
    onSettled: (_d, _e, vars) => {
      setPendingResults((prev) => {
        const next = { ...prev };
        delete next[vars.pairing_id];
        return next;
      });
      invalidate();
    },
  });

  // Auto-completion: the deadline lives on the server; this only mirrors it.
  const autoQuery = useQuery({
    queryKey: ["round-auto-completion", tournament.id],
    queryFn: () => reconcile({ data: { tournament_id: tournament.id } }),
    refetchInterval: (q) => (q.state.data?.pending.length ? 30_000 : false),
    retry: false,
  });
  const autoState = autoQuery.data;
  const tabsRef = useRef<HTMLDivElement>(null);
  const selectedTabId = selected?.id;
  // Scroll only the tab strip sideways, and only when the selected round changes,
  // so result saves/refetches never move the page.
  useEffect(() => {
    const list = tabsRef.current;
    const tab = selectedTabId
      ? list?.querySelector<HTMLElement>(`[data-round-tab="${selectedTabId}"]`)
      : null;
    if (!list || !tab) return;
    const left = tab.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft || left + tab.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollTo({ left: Math.max(0, left - 8) });
    }
  }, [selectedTabId]);
  const clockOffsetMs = useMemo(
    () => (autoState ? Date.parse(autoState.server_now) - autoQuery.dataUpdatedAt : 0),
    [autoState, autoQuery.dataUpdatedAt],
  );
  const pendingAuto = autoState?.pending.find((p) => p.round_id === selected?.id) ?? null;
  const autoRemaining = useCountdown(pendingAuto?.auto_complete_at ?? null, clockOffsetMs);
  const startQuery = useQuery({
    queryKey: ["round-auto-start", tournament.id],
    queryFn: () => reconcileStart({ data: { tournament_id: tournament.id } }),
    refetchInterval: (query) => (query.state.data?.pending.length ? 15_000 : false),
    retry: false,
  });
  const pendingStart = startQuery.data?.pending.find((round) => round.round_id === selected?.id);
  const startClockOffset = startQuery.data
    ? Date.parse(startQuery.data.server_now) - startQuery.dataUpdatedAt
    : 0;
  const startRemaining = useCountdown(pendingStart?.auto_start_at ?? null, startClockOffset);
  // When the countdown card is on screen its pencil already reschedules, so the header button would duplicate it.
  const startTimerShown = Boolean(pendingStart && startRemaining !== null && startRemaining > 0);
  const refetchStart = startQuery.refetch;
  useEffect(() => {
    if (startRemaining === 0) void refetchStart();
  }, [startRemaining, refetchStart]);
  useEffect(() => {
    if (startQuery.data?.started) {
      void qc.invalidateQueries({ queryKey: ["rounds", tournament.id] });
      void qc.invalidateQueries({ queryKey: ["tournament", tournament.slug] });
      setStartTarget(null);
      toast.success("Round started automatically");
    }
  }, [startQuery.data, qc, tournament.id, tournament.slug]);
  const scheduleStartMut = useMutation({
    mutationFn: async (input: { minutes: number; target?: (typeof rounds)[number] | null }) => {
      const target = input.target ?? startTarget;
      if (!target) throw new Error("Select a published round first.");
      await qc.cancelQueries({ queryKey: ["round-auto-start", tournament.id] });
      const saved = await scheduleStart({ data: { round_id: target.id, minutes: input.minutes } });
      return { saved, target };
    },
    onSuccess: ({ saved, target }) => {
      {
        qc.setQueryData<RoundAutoStartState>(["round-auto-start", tournament.id], (previous) => ({
          server_now: new Date(Date.now() + startClockOffset).toISOString(),
          started: 0,
          pending: [
            ...(previous?.pending.filter((round) => round.round_id !== target.id) ?? []),
            {
              round_id: target.id,
              round_number: target.round_number,
              auto_start_at: saved.auto_start_at,
            },
          ],
        }));
      }
      setStartTarget(null);
      void refetchStart();
      toast.success("Round start scheduled");
    },
    onError: fail,
  });
  const cancelStartMut = useMutation({
    mutationFn: (id: string) => cancelStart({ data: { round_id: id } }),
    onSuccess: () => {
      void refetchStart();
      toast.success("Automatic start cancelled");
    },
    onError: fail,
  });

  useEffect(() => {
    if (autoState?.completed) {
      invalidate();
      toast.success("Round auto-completed");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoState]);

  // Deadline reached on screen: ask the server to reconcile (it decides).
  const reconcileNow = autoQuery.refetch;
  useEffect(() => {
    if (autoRemaining === 0) void reconcileNow();
  }, [autoRemaining, reconcileNow]);

  // Spotlight the auto-complete countdown the moment the last result lands,
  // mirroring the publish flow's start-timer spotlight.
  // Keyed by the armed deadline, so the spotlight fires once the server's
  // auto-complete deadline arrives (it lands after the optimistic result).
  const completionSpotRef = useRef<{ id: string | null; deadline: string | null }>({
    id: null,
    deadline: null,
  });
  useEffect(() => {
    const id = selected?.id ?? null;
    const deadline =
      pendingAuto && pendingAuto.round_id === id ? pendingAuto.auto_complete_at : null;
    const prev = completionSpotRef.current;
    if (id !== prev.id) {
      completionSpotRef.current = { id, deadline };
      return;
    }
    if (deadline && deadline !== prev.deadline) {
      completionSpotRef.current = { id, deadline };
      if (selected && isRoundFullyResulted(selected.pairings) && (autoRemaining ?? 0) > 0)
        setTimerSpotlight(true);
    } else if (!deadline && prev.deadline) {
      completionSpotRef.current = { id, deadline: null };
    }
  }, [selected, pendingAuto, autoRemaining]);

  const refreshAuto = () =>
    qc.invalidateQueries({ queryKey: ["round-auto-completion", tournament.id] });

  const keepEditingMut = useMutation({
    mutationFn: (id: string) => cancelAuto({ data: { round_id: id } }),
    onSuccess: () => {
      refreshAuto();
      toast.success("Auto-completion cancelled — keep editing");
    },
    onError: fail,
  });

  const nextRoundNumber = (rounds.at(-1)?.round_number ?? 0) + 1;
  const canCreateNext = nextRoundNumber <= tournament.num_rounds;
  // Once the latest round is completed (all results published), generating the
  // next round is the action to notice, so it gets the primary button look.
  const highlightGenerate = canCreateNext && rounds.at(-1)?.phase === "completed";

  return (
    <CenterSection
      title="Rounds"
      className="rounds-reference"
      actions={
        <Button
          size="sm"
          variant={highlightGenerate ? "default" : "outline"}
          className="press min-h-10 rounded-full px-4 type-footnote"
          disabled={!canCreateNext}
          loading={generateMut.isPending}
          onClick={() => setGenerateTarget({})}
        >
          {generateMut.isPending
            ? "Generating…"
            : canCreateNext
              ? `Generate round ${nextRoundNumber}`
              : "All rounds created"}
        </Button>
      }
    >
      {rounds.length > 0 ? (
        <div
          ref={tabsRef}
          role="tablist"
          aria-label="Rounds"
          className="rounds-tabs flex gap-2 max-sm:-mx-1 max-sm:overflow-x-auto max-sm:px-1 sm:flex-wrap"
        >
          {rounds.map((r) => (
            <Button
              key={r.id}
              role="tab"
              aria-selected={selected?.id === r.id}
              size="sm"
              variant={selected?.id === r.id ? "default" : "outline"}
              className="rounds-tab press shrink-0 type-footnote"
              aria-label={`Round ${r.round_number}, ${ROUND_PHASE_LABELS[r.phase]}`}
              data-round-tab={r.id}
              onClick={() => setSelectedId(r.id)}
            >
              {r.phase === "completed" ? (
                <Check className="rounds-tab-check" aria-hidden="true" />
              ) : (
                <span className={`rounds-tab-dot rounds-tab-dot-${r.phase}`} aria-hidden="true" />
              )}
              Round {r.round_number}
              {selected?.id === r.id ? (
                <span className="rounds-tab-status">· {ROUND_PHASE_LABELS[r.phase]}</span>
              ) : null}
            </Button>
          ))}
        </div>
      ) : null}

      {roundsQuery.isLoading ? (
        <TournamentRoundsSkeleton />
      ) : roundsQuery.error ? (
        <PanelError
          message="Couldn't load rounds. Please try again."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={roundsQuery.isFetching}
              onClick={() => void roundsQuery.refetch()}
            >
              Retry
            </Button>
          }
        />
      ) : null}

      {generateMut.isPending ? (
        <div role="status" aria-live="polite" className="space-y-3">
          <p className="animate-pulse text-muted-foreground type-subheadline">
            {generateMut.variables?.regenerate
              ? `Re-pairing round ${generateMut.variables.round_number}…`
              : `Pairing round ${nextRoundNumber}…`}
          </p>
          <TournamentPairingsSkeleton />
        </div>
      ) : roundsQuery.isLoading || roundsQuery.error ? null : rounds.length === 0 ? (
        <RoundsEmptyState
          ctaLabel={canCreateNext ? `Generate round ${nextRoundNumber}` : "All rounds created"}
          disabled={!canCreateNext || generateMut.isPending}
          onGenerate={() => setGenerateTarget({})}
        />
      ) : null}

      {timerSpotlight ? (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-background/50 backdrop-blur-sm animate-in fade-in duration-300"
          onClick={() => setTimerSpotlight(false)}
        />
      ) : null}

      {selected && !generateMut.isPending ? (
        <section className="space-y-5">
          <RoundOverview
            round={selected}
            editAction={
              !isRoundLocked(selected.phase) ? (
                <Button variant="outline" className="press" onClick={() => setEditing(true)}>
                  Edit pairings
                </Button>
              ) : null
            }
            timer={
              pendingStart && startRemaining !== null && startRemaining > 0 ? (
                <div
                  className={
                    timerSpotlight
                      ? "relative z-50 rounded-2xl bg-card shadow-2xl ring-2 ring-primary transition-shadow"
                      : undefined
                  }
                >
                  <RoundCountdown
                    key={selected.id}
                    label="Starts in"
                    remaining={startRemaining}
                    duration={
                      selected.published_at
                        ? Math.max(
                            1,
                            Date.parse(pendingStart.auto_start_at) -
                              Date.parse(selected.published_at),
                          )
                        : startRemaining
                    }
                    busy={cancelStartMut.isPending || scheduleStartMut.isPending}
                    onEdit={() => setStartTarget(selected)}
                    onCancel={() => cancelStartMut.mutate(selected.id)}
                  />
                </div>
              ) : publishMut.isPending || (scheduleStartMut.isPending && !pendingStart) ? (
                <p role="status" className="animate-pulse text-muted-foreground type-subheadline">
                  Setting the start timer…
                </p>
              ) : null
            }
            completionIndicator={
              pendingAuto && autoRemaining !== null ? (
                <div
                  className={
                    timerSpotlight
                      ? "relative z-50 rounded-2xl bg-card shadow-2xl ring-2 ring-primary transition-shadow"
                      : undefined
                  }
                >
                  <RoundCountdown
                    key={selected.id}
                    label="Auto-completes in"
                    remaining={autoRemaining}
                    duration={AUTO_COMPLETE_DELAY_MS}
                    busy={keepEditingMut.isPending}
                    onCancel={() => keepEditingMut.mutate(selected.id)}
                  />
                </div>
              ) : null
            }
            actions={
              <>
                {canPublish(selected.phase) ? (
                  <Button
                    className="press rounds-primary"
                    disabled={clickLock.locked}
                    loading={publishMut.isPending}
                    onClick={() =>
                      selected.round_number === 1
                        ? setPublishTarget(selected)
                        : clickLock.guard(() => publishMut.mutate(selected.id))
                    }
                  >
                    {publishMut.isPending ? "Publishing…" : "Publish"}
                  </Button>
                ) : null}
                {canStart(selected.phase) ? (
                  <>
                    <Button
                      className="press rounds-primary"
                      disabled={clickLock.locked}
                      loading={startMut.isPending}
                      onClick={() => clickLock.guard(() => startMut.mutate(selected.id))}
                    >
                      {startMut.isPending ? "Starting…" : "Start round"}
                    </Button>
                    {!startTimerShown ? (
                      <Button
                        variant="outline"
                        className="press"
                        disabled={startMut.isPending || scheduleStartMut.isPending}
                        onClick={() => setStartTarget(selected)}
                      >
                        <span className="max-sm:hidden">
                          {pendingStart ? "Change start time" : "Schedule start"}
                        </span>
                        <span className="sm:hidden">
                          {pendingStart ? "Change time" : "Schedule start"}
                        </span>
                      </Button>
                    ) : null}
                  </>
                ) : null}
                {canComplete(selected.phase) ? (
                  <Button
                    className="press rounds-primary"
                    disabled={!isRoundFullyResulted(selected.pairings)}
                    loading={completeMut.isPending}
                    title={
                      isRoundFullyResulted(selected.pairings)
                        ? undefined
                        : "Every playable board needs a result before the round can be completed. Byes are automatic."
                    }
                    onClick={() => completeMut.mutate(selected.id)}
                  >
                    {completeMut.isPending ? "Completing…" : "Complete round"}
                  </Button>
                ) : null}
                {!isRoundLocked(selected.phase) ||
                canUnpublish(selected.phase) ||
                canUnlockResults(selected.phase) ? (
                  <RowActions label={`More actions for round ${selected.round_number}`}>
                    {!isRoundLocked(selected.phase) ? (
                      <>
                        <DropdownMenuItem
                          disabled={generateMut.isPending}
                          onSelect={() =>
                            setGenerateTarget({
                              round_number: selected.round_number,
                              regenerate: true,
                            })
                          }
                        >
                          Regenerate
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive"
                          disabled={deleteMut.isPending}
                          onSelect={() => setDeleteTarget(selected)}
                        >
                          Delete round
                        </DropdownMenuItem>
                      </>
                    ) : null}
                    {canStart(selected.phase) && pendingStart ? (
                      <>
                        <DropdownMenuItem
                          disabled={cancelStartMut.isPending}
                          onSelect={() => cancelStartMut.mutate(selected.id)}
                        >
                          Cancel timer
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                      </>
                    ) : null}
                    {canUnpublish(selected.phase) ? (
                      <DropdownMenuItem
                        className="text-destructive"
                        disabled={unpublishMut.isPending}
                        onSelect={() => unpublishMut.mutate(selected.id)}
                      >
                        Undo publish
                      </DropdownMenuItem>
                    ) : null}
                    {canUnlockResults(selected.phase) ? (
                      <DropdownMenuItem
                        disabled={unlockMut.isPending}
                        onSelect={() => setUnlockTarget(selected)}
                      >
                        Unlock results
                      </DropdownMenuItem>
                    ) : null}
                  </RowActions>
                ) : null}
              </>
            }
          />
          <div>
            <PairingsTable
              pairings={selected.pairings}
              resultsEnabled={canEnterResults(selected.phase) && selected.phase !== "completed"}
              pendingIds={pendingResults}
              errors={resultErrors}
              onResultChange={(pairing_id, result_code) =>
                resultMut.mutate({ pairing_id, result_code })
              }
            />
          </div>
        </section>
      ) : null}

      {selected ? (
        <PairingEditorDialog
          open={editing}
          onOpenChange={setEditing}
          pairings={selected.pairings}
          players={players}
          submitting={saveMut.isPending}
          onSubmit={(pairings) => saveMut.mutate(pairings)}
        />
      ) : null}

      {startTarget ? (
        <RoundStartDialog
          key={startTarget.id}
          roundNumber={startTarget.round_number}
          busy={scheduleStartMut.isPending || startMut.isPending || clickLock.locked}
          onDismiss={() => setStartTarget(null)}
          onSchedule={(minutes) => clickLock.guard(() => scheduleStartMut.mutate({ minutes }))}
          onStartNow={() => clickLock.guard(() => startMut.mutate(startTarget.id))}
        />
      ) : null}

      <AlertDialog open={!!publishTarget} onOpenChange={(open) => !open && setPublishTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish round {publishTarget?.round_number}?</AlertDialogTitle>
            <AlertDialogDescription>
              Publishing locks the pairings and makes them visible to players. You can undo the
              publish while no results have been recorded.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={publishMut.isPending || clickLock.locked}
              onClick={(event) => {
                event.preventDefault();
                const target = publishTarget;
                if (target) clickLock.guard(() => publishMut.mutate(target.id));
              }}
            >
              Publish
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RoundGenerateDialog
        open={generateTarget !== null}
        roundNumber={generateTarget?.round_number ?? nextRoundNumber}
        regenerate={generateTarget?.regenerate ?? false}
        eligibility={eligibilityQuery.data}
        enrolledCount={players.length}
        loading={eligibilityQuery.isLoading}
        failed={eligibilityQuery.isError}
        busy={generateMut.isPending}
        onDismiss={() => setGenerateTarget(null)}
        onConfirm={() => {
          if (generateTarget) generateMut.mutate(generateTarget);
          setGenerateTarget(null);
        }}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete round {deleteTarget?.round_number}?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the round and its pairings.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMut.isPending}
              onClick={() => {
                if (deleteTarget) deleteMut.mutate(deleteTarget.id);
                setDeleteTarget(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!unlockTarget} onOpenChange={(open) => !open && setUnlockTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Unlock results for round {unlockTarget?.round_number}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This reopens the round for corrections and is recorded in the audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={unlockMut.isPending}
              onClick={() => {
                if (unlockTarget) unlockMut.mutate(unlockTarget.id);
                setUnlockTarget(null);
              }}
            >
              Unlock results
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </CenterSection>
  );
}
