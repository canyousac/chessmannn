import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CreatePlayoffDialog } from "./CreatePlayoffDialog";
import { listPlayoffProviders } from "@/services/playoffs/playoff-providers";
import type { PlayoffRequirementEvaluation } from "@/services/playoffs/playoff-requirement";
import type { PlayoffCandidate, PlayoffPurpose } from "@/services/playoffs/playoffs.types";

interface Props {
  evaluation: PlayoffRequirementEvaluation;
  submitting?: boolean;
  onSubmit: (input: {
    name: string;
    purpose: PlayoffPurpose;
    player_ids: string[];
    notes?: string;
  }) => void;
}

/**
 * Configuration Review workflow (Phase 14.3.1).
 *
 * A required playoff the configured format cannot host is an incomplete
 * configuration, not a technical error. The organizer reviews the format and
 * the qualified field, then confirms the playoff explicitly.
 */
export function PlayoffConfigurationReview({ evaluation, submitting, onSubmit }: Props) {
  const [open, setOpen] = useState(false);
  const [showPlayers, setShowPlayers] = useState(false);
  const config = evaluation.configuration;

  const candidates = useMemo<PlayoffCandidate[]>(
    () =>
      evaluation.qualified.map((q) => ({
        player_id: q.player_id,
        name: q.name,
        rating: 0,
        rank: q.rank,
        score: q.score,
        tied_for_first: true,
      })),
    [evaluation.qualified],
  );

  return (
    <Card className="border-warning/50">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="size-4 text-text-warning" aria-hidden="true" />
            Playoff Configuration Review Required
          </CardTitle>
          <Badge variant="outline">Awaiting review</Badge>
        </div>
        <CardDescription>
          A playoff is required, but the configured playoff format cannot host the qualified field.
          No draft has been created.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 type-subheadline">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          <Field label="Current format" value={config.providerLabel} />
          <Field label="Maximum players" value={String(config.maxPlayers)} />
          <Field label="Minimum players" value={String(config.minPlayers)} />
          <Field label="Qualified players" value={String(config.qualifiedPlayerCount)} />
        </dl>

        {config.reason && (
          <p className="rounded border border-warning/40 bg-warning/10 p-2">{config.reason}</p>
        )}
        {config.recommendedAction && (
          <p className="text-muted-foreground">{config.recommendedAction}</p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setOpen(true)}>Edit playoff configuration</Button>
          <Button variant="outline" onClick={() => setShowPlayers((v) => !v)}>
            {showPlayers ? "Hide qualified players" : "View qualified players"}
          </Button>
        </div>

        {showPlayers && (
          <ol className="list-decimal space-y-0.5 pl-5">
            {evaluation.qualified.map((q) => (
              <li key={q.player_id}>
                {q.name} — rank {q.rank}, {q.score} pts
              </li>
            ))}
          </ol>
        )}

        <div className="space-y-1">
          <p className="font-medium">Supported playoff formats</p>
          <ul className="space-y-0.5 text-muted-foreground">
            {listPlayoffProviders().map((p) => (
              <li key={p.provider}>
                {p.label} — {p.minPlayers}–{p.maxPlayers} players
                {p.supportsAutomaticDraft ? "" : " (not available yet)"}
              </li>
            ))}
          </ul>
        </div>
      </CardContent>

      <CreatePlayoffDialog
        open={open}
        onOpenChange={setOpen}
        candidates={candidates}
        submitting={submitting}
        onSubmit={(input) => {
          setOpen(false);
          onSubmit(input);
        }}
      />
    </Card>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
