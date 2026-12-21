// Phase 8.5 — the refund history list.
//
// Presentation only: every row comes from `listPaymentRefunds`; amounts arrive
// already converted to integer minor units by the container. Nothing here
// decides eligibility or writes anything.

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatRefundAmount, organizerRefundStatusLabel, type RefundStatus } from "@/lib/payment";

export interface RefundHistoryItem {
  id: string;
  /** Integer minor units (paise). */
  amount: number;
  currency: string;
  status: RefundStatus;
  reason: string;
  attempt: number;
  providerRefundId: string | null;
  requestedAt: string;
  decidedAt: string | null;
}

export interface RefundHistoryProps {
  items: readonly RefundHistoryItem[];
  /** When set, processing refunds with a provider ID show "Check refund status". */
  onCheckStatus?: (refundId: string) => void;
  /** The refund currently being checked; its button is disabled. */
  checkingId?: string | null;
}

const BADGE_VARIANT: Readonly<
  Record<RefundStatus, "default" | "secondary" | "destructive" | "outline">
> = Object.freeze({
  requested: "secondary",
  processing: "secondary",
  succeeded: "default",
  failed: "destructive",
  cancelled: "outline",
});

export function RefundHistory({ items, onCheckStatus, checkingId = null }: RefundHistoryProps) {
  if (items.length === 0) {
    return (
      <p className="text-muted-foreground type-subheadline">No refunds on this payment yet.</p>
    );
  }

  return (
    <ol aria-label="Refund history" className="space-y-3">
      {items.map((item) => (
        <li key={item.id} className="border-border rounded-md border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="type-subheadline font-semibold">
              {formatRefundAmount(item.amount, item.currency)}
            </p>
            <Badge variant={BADGE_VARIANT[item.status]}>
              {organizerRefundStatusLabel(item.status)}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1 type-caption-1">
            Attempt {item.attempt} ·{" "}
            <time dateTime={item.requestedAt}>{new Date(item.requestedAt).toLocaleString()}</time>
            {item.decidedAt ? ` · decided ${new Date(item.decidedAt).toLocaleString()}` : ""}
          </p>
          <p className="mt-1 type-subheadline break-words">{item.reason}</p>
          {item.providerRefundId ? (
            <p className="text-muted-foreground mt-1 type-caption-1 break-words">
              Provider refund ID: {item.providerRefundId}
            </p>
          ) : null}
          {onCheckStatus && item.status === "processing" && item.providerRefundId ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 min-h-11"
              disabled={checkingId !== null}
              aria-busy={checkingId === item.id}
              onClick={() => onCheckStatus(item.id)}
            >
              {checkingId === item.id ? "Checking…" : "Check refund status"}
            </Button>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
