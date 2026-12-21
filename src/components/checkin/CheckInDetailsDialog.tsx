// Phase 6.0 Sprint 4 — attendance details + undo.
//
// Reads the existing attendance record on the roster row (no extra query) and
// offers the single reversible action: undo. The audit row survives an undo.

import { Clock, RotateCcw, UserCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { formatCheckedInAt, type AttendanceRow } from "@/lib/checkin/attendance";
import { methodLabel } from "@/lib/checkin/timeline";

export interface CheckInDetailsDialogProps {
  row: AttendanceRow | null;
  onOpenChange: (open: boolean) => void;
  isUndoing: boolean;
  onUndo: (registrationId: string) => void;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="type-caption-1 uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="type-subheadline font-medium">{value}</dd>
    </div>
  );
}

export function CheckInDetailsDialog({
  row,
  onOpenChange,
  isUndoing,
  onUndo,
}: CheckInDetailsDialogProps) {
  return (
    <ResponsiveDialog
      open={row !== null}
      onOpenChange={onOpenChange}
      title={
        <>
          <UserCheck className="size-5" aria-hidden />
          Check-in details
        </>
      }
      description={row?.full_name ?? ""}
      className="sm:max-w-md"
    >
      {row === null ? null : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-3">
            <Field label="Time" value={formatCheckedInAt(row.checked_in_at)} />
            <Field label="Method" value={methodLabel(row.method)} />
            <Field label="Checked in by" value={row.checked_in_by ?? "—"} />
            <Field label="Registration #" value={row.registration_number ?? "—"} />
          </dl>

          <p className="flex items-start gap-2 rounded bg-muted/50 p-3 type-caption-1 text-muted-foreground">
            <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Undoing keeps the attendance record for the audit timeline — it only marks the player as
            not yet arrived.
          </p>

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="min-h-11"
              disabled={isUndoing || !row.checked_in}
              onClick={() => onUndo(row.registration_id)}
            >
              <RotateCcw className="size-4" aria-hidden />
              {isUndoing ? "Undoing…" : "Undo check-in"}
            </Button>
          </div>
        </div>
      )}
    </ResponsiveDialog>
  );
}
