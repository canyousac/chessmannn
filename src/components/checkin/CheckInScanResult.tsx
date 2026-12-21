// Phase 6.0 Sprint 2 — scan result preview / duplicate / error card.

import { AlertCircle, CheckCircle2, Clock, UserCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ScanOutcome } from "@/lib/checkin/scan";
import { formatCheckedInAt } from "@/lib/checkin/attendance";

export interface CheckInScanResultProps {
  outcome: ScanOutcome;
  isSubmitting: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="type-caption-1 uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="type-subheadline font-medium">{value}</dd>
    </div>
  );
}

export function CheckInScanResult({
  outcome,
  isSubmitting,
  onConfirm,
  onDismiss,
}: CheckInScanResultProps) {
  if (outcome.kind === "error") {
    return (
      <div
        role="alert"
        className="space-y-3 rounded border border-destructive/40 bg-destructive/10 p-4"
      >
        <div className="flex items-start gap-2 type-subheadline">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{outcome.message}</span>
        </div>
        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={onDismiss}>
          Scan again
        </Button>
      </div>
    );
  }

  const { player } = outcome;
  const duplicate = outcome.kind === "already_checked_in";

  return (
    <div className="space-y-4 rounded border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="type-callout font-semibold">{player.full_name}</h3>
          <p className="type-subheadline text-muted-foreground">
            {player.tournament_name ?? "This tournament"}
          </p>
        </div>
        <Badge variant={duplicate ? "secondary" : "default"} className="shrink-0">
          {duplicate ? "Already checked in" : "Ready"}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Registration #" value={player.registration_number ?? "—"} />
        <Field label="Category" value={player.category ?? "—"} />
        <Field label="Rating" value={player.rating === null ? "Unrated" : String(player.rating)} />
        <Field label="Payment" value={player.payment_status ?? "No payment required"} />
        <Field label="Registration" value={player.status} />
      </dl>

      {duplicate ? (
        <div className="space-y-2 rounded bg-muted/50 p-3 type-subheadline">
          <p className="flex items-center gap-2 font-medium">
            <Clock className="size-4" aria-hidden />
            {formatCheckedInAt(outcome.attendance.checked_in_at)}
          </p>
          <p className="text-muted-foreground">
            Checked in by {outcome.attendance.checked_in_by_self ? "you" : "another organizer"}
            {outcome.attendance.method ? ` · ${outcome.attendance.method}` : ""}
          </p>
          <Button type="button" variant="outline" className="min-h-11 w-full" onClick={onDismiss}>
            <CheckCircle2 className="size-4" aria-hidden />
            Scan next player
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            className="min-h-12 flex-1 type-callout"
            onClick={onConfirm}
            disabled={isSubmitting}
          >
            <UserCheck className="size-5" aria-hidden />
            {isSubmitting ? "Checking in…" : "Check in"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="min-h-12"
            onClick={onDismiss}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
