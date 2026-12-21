// Phase 6.0 Sprint 4 — bulk check-in confirmation + partial-success summary.
//
// One dialog, two phases: confirm (how many selected / eligible / skipped) and
// result (how many were written, already in, or skipped and why). Bulk never
// aborts on a mixed batch — the summary is the deliverable.

import { CheckCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BULK_SKIP_LABELS,
  summarizeBulkResults,
  type BulkCheckInPlan,
  type BulkCheckInResult,
  type BulkSkipReason,
} from "@/lib/checkin/bulk";

export interface CheckInBulkDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: BulkCheckInPlan;
  results: BulkCheckInResult[] | null;
  isSubmitting: boolean;
  onConfirm: () => void;
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border border-border p-3">
      <p className="type-caption-1 uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export function CheckInBulkDialog({
  open,
  onOpenChange,
  plan,
  results,
  isSubmitting,
  onConfirm,
}: CheckInBulkDialogProps) {
  const summary = results === null ? null : summarizeBulkResults(results);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 type-callout">
            <CheckCheck className="size-5" aria-hidden />
            {summary === null ? "Check in selected players" : "Bulk check-in complete"}
          </DialogTitle>
          <DialogDescription>
            {summary === null
              ? "Each player is validated individually — the same rules as a QR scan."
              : "Some players may have been skipped. Nothing else was changed."}
          </DialogDescription>
        </DialogHeader>

        {summary === null ? (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Selected" value={plan.selected.length} />
              <Stat label="Eligible" value={plan.eligible.length} />
              <Stat label="Skipped" value={plan.skipped.length} />
            </div>

            {plan.skipped.length > 0 ? (
              <ul className="max-h-40 space-y-1 overflow-y-auto rounded bg-muted/50 p-3 type-subheadline">
                {plan.skipped.map((skip) => (
                  <li key={skip.registration_id} className="flex justify-between gap-3">
                    <span className="truncate">{skip.full_name}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {BULK_SKIP_LABELS[skip.reason]}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="min-h-11"
                disabled={isSubmitting || plan.eligible.length === 0}
                onClick={onConfirm}
              >
                {isSubmitting
                  ? "Checking in…"
                  : `Check in ${plan.eligible.length} player${plan.eligible.length === 1 ? "" : "s"}`}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3" role="status">
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Checked in" value={summary.checkedIn} />
              <Stat label="Already in" value={summary.alreadyCheckedIn} />
              <Stat label="Skipped" value={summary.skipped} />
            </div>

            {Object.keys(summary.byReason).length > 0 ? (
              <ul className="space-y-1 rounded bg-muted/50 p-3 type-subheadline">
                {Object.entries(summary.byReason).map(([reason, count]) => (
                  <li key={reason} className="flex justify-between gap-3">
                    <span>{BULK_SKIP_LABELS[reason as BulkSkipReason] ?? reason}</span>
                    <span className="tabular-nums text-muted-foreground">{count}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="flex justify-end">
              <Button type="button" className="min-h-11" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
