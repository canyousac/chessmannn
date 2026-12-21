// Phase 3.5 — bulk verification actions.
//
// The state machine decides what a selection can do (`planBulkDecision`), so an
// action that would half-apply is reported before anything is sent.

import { Button } from "@/components/ui/button";
import { planBulkDecision, type PaymentDecision } from "@/lib/payment";
import type { PaymentInboxRow } from "@/services/payment/paymentVerification.functions";

export interface PaymentBulkBarProps {
  rows: readonly PaymentInboxRow[];
  selected: ReadonlySet<string>;
  pending: boolean;
  onDecide: (ids: readonly string[], decision: PaymentDecision) => void;
  onClear: () => void;
}

export function PaymentBulkBar({
  rows,
  selected,
  pending,
  onDecide,
  onClear,
}: PaymentBulkBarProps) {
  // Phase 7.4 — a gateway row can never enter a manual bulk decision, even if
  // its id somehow ends up in the selection set.
  const chosen = rows
    .filter((row) => selected.has(row.id) && !row.isGateway)
    .map((row) => ({ id: row.id, status: row.status }));
  if (chosen.length === 0) return null;

  const approvable = planBulkDecision(chosen, "approve").eligible;
  const rejectable = planBulkDecision(chosen, "reject").eligible;
  const reuploadable = planBulkDecision(chosen, "request_reupload").eligible;

  return (
    <div
      role="region"
      aria-label="Bulk payment actions"
      className="bg-muted/60 sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border p-3 backdrop-blur"
    >
      <p aria-live="polite" className="type-subheadline font-medium">
        {chosen.length} selected
      </p>
      <Button
        type="button"
        size="sm"
        className="min-h-11"
        disabled={pending || approvable.length === 0}
        onClick={() => onDecide(approvable, "approve")}
      >
        Approve {approvable.length > 0 ? `(${approvable.length})` : ""}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="min-h-11"
        disabled={pending || rejectable.length === 0}
        onClick={() => onDecide(rejectable, "reject")}
      >
        Reject {rejectable.length > 0 ? `(${rejectable.length})` : ""}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="min-h-11"
        disabled={pending || reuploadable.length === 0}
        onClick={() => onDecide(reuploadable, "request_reupload")}
      >
        Request re-upload {reuploadable.length > 0 ? `(${reuploadable.length})` : ""}
      </Button>
      <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={onClear}>
        Clear selection
      </Button>
    </div>
  );
}
