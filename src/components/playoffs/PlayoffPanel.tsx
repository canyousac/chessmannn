import { useMemo } from "react";
import { toastError } from "@/lib/errors/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ReportTableView } from "@/components/reports/ReportTableView";
import { CenterSection } from "@/components/registration/center/CenterSection";
import { PanelError, PanelSkeleton } from "@/components/common/PanelStates";
import { BracketView } from "./BracketView";
import { getStandings } from "@/services/standings/standings.functions";
import {
  clearPlayoffResult,
  createPlayoff,
  deletePlayoff,
  recordPlayoffResult,
  resetPlayoff,
} from "@/services/playoffs/playoffs.functions";
import {
  evaluatePlayoffRequirementFn,
  startPlayoff,
} from "@/services/playoffs/playoff-requirement.functions";
import { tiedForFirst } from "@/services/playoffs/bracket-builder";
import type { PlayoffMatchResult } from "@/services/playoffs/playoffs.types";
import { PLAYOFF_EVALUATION_STATUS_LABELS } from "@/services/playoffs/playoff-configuration";
import { buildPlayoffEvaluationReport, buildPlayoffReports } from "@/lib/reports/playoff-reports";
import { PlayoffConfigurationReview } from "./PlayoffConfigurationReview";
import type { PlayoffPurpose } from "@/services/playoffs/playoffs.types";

interface Props {
  tournamentId: string;
  tournamentStatus: string;
}

/**
 * Organizer playoff panel (Phase 14 / 14.3, ADR-0020).
 *
 * The organizer never decides whether a playoff is needed: once the tournament
 * is completed the system evaluates the resolved standings and, when a
 * position is genuinely unresolved, drafts the bracket automatically.
 */
export function PlayoffPanel({ tournamentId, tournamentStatus }: Props) {
  const qc = useQueryClient();

  const evaluate = useServerFn(evaluatePlayoffRequirementFn);
  const fetchStandings = useServerFn(getStandings);
  const start = useServerFn(startPlayoff);
  const record = useServerFn(recordPlayoffResult);
  const clear = useServerFn(clearPlayoffResult);
  const reset = useServerFn(resetPlayoff);
  const remove = useServerFn(deletePlayoff);
  const create = useServerFn(createPlayoff);

  const requirementQ = useQuery({
    queryKey: ["playoff-requirement", tournamentId, tournamentStatus],
    queryFn: () => evaluate({ data: { tournament_id: tournamentId } }),
  });
  const standingsQ = useQuery({
    queryKey: ["standings", tournamentId, 0],
    queryFn: () => fetchStandings({ data: { tournament_id: tournamentId } }),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["playoff-requirement", tournamentId] });
    qc.invalidateQueries({ queryKey: ["playoff", tournamentId] });
  };
  const fail = (e: unknown) =>
    toastError(e, "We couldn't complete that playoff action. Please try again.");

  const createMut = useMutation({
    mutationFn: (input: {
      name: string;
      purpose: PlayoffPurpose;
      player_ids: string[];
      notes?: string;
    }) => create({ data: { ...input, tournament_id: tournamentId, type: "single_elimination" } }),
    onSuccess: () => {
      invalidate();
      toast.success("Playoff configured");
    },
    onError: fail,
  });

  const startMut = useMutation({
    mutationFn: (playoffId: string) => start({ data: { playoff_id: playoffId } }),
    onSuccess: () => {
      invalidate();
      toast.success("Playoff started");
    },
    onError: fail,
  });

  const recordMut = useMutation({
    mutationFn: (vars: { matchId: string; result: PlayoffMatchResult }) =>
      record({ data: { match_id: vars.matchId, result: vars.result } }),
    onSuccess: (bundle) => {
      invalidate();
      if (bundle.champion_name) toast.success(`${bundle.champion_name} wins the playoff`);
      else toast.success("Result recorded");
    },
    onError: fail,
  });

  const clearMut = useMutation({
    mutationFn: (matchId: string) => clear({ data: { match_id: matchId } }),
    onSuccess: () => {
      invalidate();
      toast.success("Result cleared");
    },
    onError: fail,
  });

  const resetMut = useMutation({
    mutationFn: (playoffId: string) => reset({ data: { playoff_id: playoffId } }),
    onSuccess: () => {
      invalidate();
      toast.success("Bracket restarted");
    },
    onError: fail,
  });

  const deleteMut = useMutation({
    mutationFn: (playoffId: string) => remove({ data: { playoff_id: playoffId } }),
    onSuccess: () => {
      invalidate();
      toast.success("Playoff deleted");
    },
    onError: fail,
  });

  const swissLeaders = useMemo(
    () => tiedForFirst(standingsQ.data?.rows ?? []).map((r) => ({ name: r.name, score: r.score })),
    [standingsQ.data],
  );

  if (requirementQ.isLoading) {
    return <PanelSkeleton label="Evaluating playoff requirement" rows={4} columns={4} />;
  }
  if (requirementQ.error || !requirementQ.data) {
    return (
      <PanelError
        message={
          requirementQ.error instanceof Error
            ? requirementQ.error.message
            : "Failed to evaluate the playoff requirement."
        }
      />
    );
  }

  const { evaluation, playoff: bundle } = requirementQ.data;
  const needsReview = evaluation.status === "CONFIGURATION_REVIEW_REQUIRED" && !bundle;
  const busy = recordMut.isPending || clearMut.isPending || resetMut.isPending;
  const evaluationReport = buildPlayoffEvaluationReport(evaluation);
  const reports = bundle ? buildPlayoffReports(bundle, swissLeaders) : [];

  return (
    <CenterSection title="Playoff" description="Decided automatically from the resolved standings.">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Playoff requirement</CardTitle>
            {evaluation.evaluated && (
              <Badge
                variant={needsReview ? "outline" : evaluation.required ? "default" : "secondary"}
              >
                {PLAYOFF_EVALUATION_STATUS_LABELS[evaluation.status]}
              </Badge>
            )}
          </div>
          <CardDescription>
            Decided automatically from the resolved standings — the tiebreak sequence is the single
            source of truth.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 type-subheadline">
          <p>{evaluation.reason}</p>

          {!evaluation.evaluated && (
            <p className="text-muted-foreground">
              Finish the tournament to run the evaluation. Status: {tournamentStatus}.
            </p>
          )}

          {evaluation.evaluated && !evaluation.required && !bundle && (
            <p className="font-medium">Champion determined. Final Results are published.</p>
          )}

          {evaluation.required && evaluation.qualified.length > 0 && (
            <div className="space-y-1">
              <p className="font-medium">Qualified players (locked)</p>
              <ol className="list-decimal space-y-0.5 pl-5">
                {evaluation.qualified.map((q) => (
                  <li key={q.player_id}>
                    {q.name} — rank {q.rank}, {q.score} pts
                  </li>
                ))}
              </ol>
            </div>
          )}

          {bundle?.playoff.status === "draft" && (
            <Button
              className="press"
              disabled={startMut.isPending}
              onClick={() => startMut.mutate(bundle.playoff.id)}
            >
              Start playoff
            </Button>
          )}
        </CardContent>
      </Card>

      {needsReview && (
        <PlayoffConfigurationReview
          evaluation={evaluation}
          submitting={createMut.isPending}
          onSubmit={(input) => createMut.mutate(input)}
        />
      )}

      {bundle && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{bundle.playoff.name}</h2>
              <p className="type-subheadline text-muted-foreground">
                {bundle.players.length} players · {bundle.playoff.num_rounds} rounds ·{" "}
                {bundle.playoff.status === "draft" ? "pending review" : bundle.playoff.status}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="press"
                disabled={busy}
                onClick={() => {
                  if (confirm("Restart the bracket? All playoff results will be discarded."))
                    resetMut.mutate(bundle.playoff.id);
                }}
              >
                Restart
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="press text-destructive"
                disabled={deleteMut.isPending}
                onClick={() => {
                  if (confirm("Delete this playoff? The tournament is not affected."))
                    deleteMut.mutate(bundle.playoff.id);
                }}
              >
                Delete
              </Button>
            </div>
          </div>

          <BracketView
            bundle={bundle}
            editable={bundle.playoff.status !== "draft"}
            busy={busy}
            onRecord={(matchId, result) => recordMut.mutate({ matchId, result })}
            onClear={(matchId) => clearMut.mutate(matchId)}
          />
        </>
      )}

      <ReportTableView table={evaluationReport} />
      {reports.map((table) => (
        <ReportTableView key={table.id} table={table} />
      ))}
    </CenterSection>
  );
}
