// Phase 3.5 — the organizer review panel.
//
// Everything shown here comes from `getPaymentReview` in one round trip: the
// player, the registration, the signed proof URL and the payment timeline.
// Decisions are delegated upward; this component never mutates status itself.
//
// The body lives in `PaymentReviewBody` so the same content can render on the
// full-page registration review workspace without a nested sheet.

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { PaymentDecision } from "@/lib/payment";
import type { PaymentReviewDetail } from "@/services/payment/paymentVerification.functions";
import type { ReactNode } from "react";

import { PaymentReviewBody } from "./PaymentReviewBody";

export interface PaymentReviewPanelProps {
  open: boolean;
  loading: boolean;
  detail: PaymentReviewDetail | null;
  pending: boolean;
  decision: PaymentDecision | null;
  onDecisionChange: (decision: PaymentDecision | null) => void;
  onDecide: (decision: PaymentDecision, note: string | null) => void;
  onSaveReview: (notes: string | null) => void;
  onClose: () => void;
  /**
   * Phase 8.5 — the organizer refund surface. Rendered only for a gateway
   * payment and supplied by the workspace, so this panel stays presentational
   * and the manual verification flow is untouched.
   */
  refundSection?: ReactNode;
}

export function PaymentReviewPanel({
  open,
  loading,
  detail,
  pending,
  decision,
  onDecisionChange,
  onDecide,
  onSaveReview,
  onClose,
  refundSection = null,
}: PaymentReviewPanelProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Payment review</SheetTitle>
          <SheetDescription>
            An organizer reads each screenshot together with its submission time.
          </SheetDescription>
        </SheetHeader>

        <PaymentReviewBody
          loading={loading}
          detail={detail}
          pending={pending}
          decision={decision}
          onDecisionChange={onDecisionChange}
          onDecide={onDecide}
          onSaveReview={onSaveReview}
          refundSection={refundSection}
        />
      </SheetContent>
    </Sheet>
  );
}
