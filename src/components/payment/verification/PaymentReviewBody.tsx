// The payment review body — extracted unchanged from `PaymentReviewPanel` so the
// identical payment facts, proof viewer, organizer notes, decisions and timeline
// can render inside the existing side sheet or directly on the full-page
// registration review workspace. No payment logic changes here.

import { DecisionDialog } from "./DecisionDialog";
import { PaymentTimeline } from "./PaymentTimeline";
import { ProofViewer } from "./ProofViewer";
import { ReviewNotesPanel } from "./ReviewNotesPanel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  PAYMENT_DECISION_LABELS,
  availableDecisions,
  evaluatePaymentDecision,
  formatPaymentAmount,
  gatewayVerificationNotice,
  isOrganizerGatewayPayment,
  organizerPaymentMethodLabel,
  organizerPaymentStatusLabel,
  paymentMethodLabel,
  paymentProviderLabel,
  type PaymentDecision,
} from "@/lib/payment";
import type { PaymentReviewDetail } from "@/services/payment/paymentVerification.functions";
import type { ReactNode } from "react";

export interface PaymentReviewBodyProps {
  loading: boolean;
  detail: PaymentReviewDetail | null;
  pending: boolean;
  decision: PaymentDecision | null;
  onDecisionChange: (decision: PaymentDecision | null) => void;
  onDecide: (decision: PaymentDecision, note: string | null) => void;
  onSaveReview: (notes: string | null) => void;
  refundSection?: ReactNode;
}

export function PaymentReviewBody({
  loading,
  detail,
  pending,
  decision,
  onDecisionChange,
  onDecide,
  onSaveReview,
  refundSection = null,
}: PaymentReviewBodyProps) {
  // Phase 7.4 — method drives the whole panel: a gateway payment is read-only
  // (no proof viewer, no manual decisions). Phase 7.2 stays the real boundary.
  const isGateway = detail
    ? isOrganizerGatewayPayment({
        provider: detail.payment.provider,
        method: detail.payment.method,
      })
    : false;
  const decisions = detail && !isGateway ? availableDecisions(detail.payment.status) : [];
  const gatewayNotice =
    detail && isGateway
      ? gatewayVerificationNotice(detail.payment.status, {
          provider: detail.payment.provider,
          method: detail.payment.method,
        })
      : null;
  const evaluation =
    detail && decision ? evaluatePaymentDecision(detail.payment.status, decision) : null;

  return (
    <>
      {loading || !detail ? (
        <div className="space-y-3 p-4">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <div className="space-y-6 p-4">
          <section aria-label="Player and registration" className="grid gap-2 sm:grid-cols-2">
            <Detail label="Player" value={detail.payment.playerName} />
            <Detail label="Registration" value={detail.payment.registrationNumber ?? "—"} />
            <Detail label="Phone" value={detail.payment.phone ?? "—"} />
            <Detail label="Email" value={detail.payment.email ?? "—"} />
            <Detail
              label="Amount"
              value={formatPaymentAmount(detail.payment.amount, detail.payment.currency)}
            />
            {isGateway ? null : <Detail label="UTR" value={detail.payment.utr ?? "—"} />}
            <Detail
              label="Payment status"
              value={organizerPaymentStatusLabel(detail.payment.status, {
                provider: detail.payment.provider,
                method: detail.payment.method,
                reuploadRequestedAt: detail.payment.reuploadRequestedAt,
                hasScreenshot: detail.payment.hasScreenshot,
              })}
            />
            <Detail label="Registration status" value={detail.payment.registrationStatus ?? "—"} />
            <Detail
              label="Method"
              value={organizerPaymentMethodLabel({
                provider: detail.payment.provider,
                method: detail.payment.method,
              })}
            />
            <Detail label="Payer note" value={detail.payment.payerNote ?? "—"} />
          </section>

          {isGateway ? (
            <section aria-label="Gateway payment" className="space-y-2">
              <h3 className="type-subheadline font-semibold">Gateway payment</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <Detail label="Provider" value={paymentProviderLabel(detail.payment.provider)} />
                <Detail label="Method" value={paymentMethodLabel(detail.payment.method)} />
                <Detail
                  label="Payment status"
                  value={organizerPaymentStatusLabel(detail.payment.status, {
                    provider: detail.payment.provider,
                    method: detail.payment.method,
                  })}
                />
                <Detail
                  label="Amount"
                  value={formatPaymentAmount(detail.payment.amount, detail.payment.currency)}
                />
                <Detail label="Currency" value={detail.payment.currency} />
                <OptionalDetail
                  label={`${paymentProviderLabel(detail.payment.provider)} order ID`}
                  value={detail.payment.providerOrderId}
                />
                <OptionalDetail
                  label="Provider payment ID"
                  value={detail.payment.providerPaymentId}
                />
                <OptionalDetail label="Provider status" value={detail.payment.providerStatus} />
                <OptionalDetail
                  label="Attempt"
                  value={
                    detail.payment.attemptCount === null
                      ? null
                      : String(detail.payment.attemptCount)
                  }
                />
                <OptionalDetail
                  label="Paid at"
                  value={
                    detail.payment.paidAt === null
                      ? null
                      : new Date(detail.payment.paidAt).toLocaleString()
                  }
                />
                <OptionalDetail label="Failure reason" value={detail.payment.failureReason} />
              </div>
            </section>
          ) : (
            <section aria-label="Payment screenshot">
              <h3 className="mb-2 type-subheadline font-semibold">Payment screenshot</h3>
              <ProofViewer
                url={detail.proofUrl}
                alt={`Payment proof submitted by ${detail.payment.playerName}`}
              />
            </section>
          )}

          {isGateway ? null : (
            <ReviewNotesPanel
              internalNotes={detail.payment.internalNotes}
              pending={pending}
              onSave={onSaveReview}
            />
          )}

          <section aria-label="Organizer actions" className="space-y-2">
            <h3 className="type-subheadline font-semibold">Decision</h3>
            {isGateway ? (
              <p className="text-muted-foreground type-subheadline">{gatewayNotice}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {decisions.map((option) => (
                  <Button
                    key={option}
                    type="button"
                    variant={option === "approve" ? "default" : "outline"}
                    className="min-h-11"
                    disabled={pending}
                    onClick={() => onDecisionChange(option)}
                  >
                    {PAYMENT_DECISION_LABELS[option]}
                  </Button>
                ))}
                {decisions.length === 0 ? (
                  <p className="text-muted-foreground type-subheadline">
                    No further transitions are allowed from this status.
                  </p>
                ) : null}
              </div>
            )}
          </section>

          {isGateway && refundSection ? refundSection : null}

          <section aria-label="Payment timeline">
            <h3 className="mb-2 type-subheadline font-semibold">Timeline</h3>
            <PaymentTimeline
              items={detail.timeline}
              isGateway={isGateway}
              provider={detail.payment.provider ?? null}
            />
          </section>
        </div>
      )}

      <DecisionDialog
        decision={decision}
        count={1}
        requiresNote={evaluation?.requiresNote ?? false}
        pending={pending}
        onCancel={() => onDecisionChange(null)}
        onConfirm={(note) => {
          if (decision) onDecide(decision, note);
        }}
      />
    </>
  );
}

function OptionalDetail({ label, value }: { label: string; value: string | null }) {
  if (value === null || value === "") return null;
  return <Detail label={label} value={value} />;
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-muted-foreground type-caption-1">{label}</p>
      <p className="type-subheadline font-medium break-words">{value}</p>
    </div>
  );
}
