// Phase 3.5 — payment timeline.
//
// Items come from `buildPaymentTimeline`; this component only renders them.

import { gatewayTimelineLabel, refundTimelineLabel, type PaymentTimelineItem } from "@/lib/payment";

export interface PaymentTimelineProps {
  items: readonly PaymentTimelineItem[];
  /**
   * Phase 7.4 — gateway payments read their events with provider wording.
   * Manual timelines keep the existing labels byte-for-byte.
   */
  isGateway?: boolean;
  /** Gateway provider (payu / cashfree), used only for wording. */
  provider?: string | null;
}

export function PaymentTimeline({
  items,
  isGateway = false,
  provider = null,
}: PaymentTimelineProps) {
  if (items.length === 0) {
    return <p className="text-muted-foreground type-subheadline">No payment events yet.</p>;
  }
  return (
    <ol aria-label="Payment timeline" className="space-y-3">
      {items.map((item) => (
        <li key={item.id} className="border-border border-l-2 pl-3">
          <p className="type-subheadline font-medium">
            {refundTimelineLabel(item.eventType) ??
              (isGateway
                ? gatewayTimelineLabel({
                    eventType: item.eventType,
                    note: item.detail,
                    toStatus: item.toStatus,
                    provider,
                  })
                : null) ??
              item.label}
          </p>
          <p className="text-muted-foreground type-caption-1">
            <time dateTime={item.at}>{new Date(item.at).toLocaleString()}</time>
            {item.fromStatus && item.toStatus ? ` · ${item.fromStatus} → ${item.toStatus}` : ""}
            {item.actor ? ` · ${item.actor}` : ""}
          </p>
          {item.detail ? <p className="mt-1 type-subheadline">{item.detail}</p> : null}
        </li>
      ))}
    </ol>
  );
}
