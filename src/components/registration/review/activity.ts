import { gatewayTimelineLabel, refundTimelineLabel } from "@/lib/payment";
import type { PaymentReviewDetail } from "@/services/payment/paymentVerification.functions";
import type { TimelineItem } from "@/lib/registration/inbox";

/** Combine authoritative audit trails without inventing lifecycle events. */
export function reviewActivity(
  registration: readonly TimelineItem[],
  payment: PaymentReviewDetail | null,
) {
  const entries = registration.map((item) => ({
    id: `registration:${item.id}`,
    label: item.label,
    detail: item.detail,
    at: item.at,
  }));
  for (const item of payment?.timeline ?? []) {
    entries.push({
      id: `payment:${item.id}`,
      label:
        refundTimelineLabel(item.eventType) ??
        (payment?.payment.isGateway
          ? gatewayTimelineLabel({
              eventType: item.eventType,
              note: item.detail,
              toStatus: item.toStatus,
              provider: payment.payment.provider,
            })
          : null) ??
        item.label,
      detail: item.detail,
      at: item.at,
    });
  }
  return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
}
