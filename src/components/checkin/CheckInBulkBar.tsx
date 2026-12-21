// Phase 6.0 Sprint 4 — floating bulk action bar.
//
// Appears only while a selection exists. Presentation only: eligibility counts
// come from the shared bulk plan, which is derived from the same rules QR and
// manual check-in enforce.

import { CheckCheck, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { BulkCheckInPlan } from "@/lib/checkin/bulk";

export interface CheckInBulkBarProps {
  plan: BulkCheckInPlan;
  onCheckIn: () => void;
  onClear: () => void;
  isBusy: boolean;
}

export function CheckInBulkBar({ plan, onCheckIn, onClear, isBusy }: CheckInBulkBarProps) {
  const selected = plan.selected.length;
  if (selected === 0) return null;

  return (
    <div
      role="region"
      aria-label="Bulk check-in actions"
      className="sticky bottom-4 z-20 mb-[env(safe-area-inset-bottom)] mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card/95 p-3 shadow-lg backdrop-blur"
    >
      <p className="type-subheadline">
        <span className="font-semibold tabular-nums">{selected}</span> selected ·{" "}
        <span className="tabular-nums">{plan.eligible.length}</span> eligible
        {plan.skipped.length > 0 ? (
          <span className="text-muted-foreground">
            {" "}
            · <span className="tabular-nums">{plan.skipped.length}</span> will be skipped
          </span>
        ) : null}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" className="min-h-11" onClick={onClear}>
          <X className="size-4" aria-hidden />
          Clear selection
        </Button>
        <Button
          type="button"
          className="min-h-11"
          onClick={onCheckIn}
          disabled={isBusy || plan.eligible.length === 0}
        >
          <CheckCheck className="size-4" aria-hidden />
          Check in selected
        </Button>
      </div>
    </div>
  );
}
