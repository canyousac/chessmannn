import { Check, ChevronDown } from "lucide-react";
import { type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CenterPill } from "@/components/registration/center/CenterShell";
import { DecisionDialog } from "@/components/payment/verification/DecisionDialog";
import { ProofViewer } from "@/components/payment/verification/ProofViewer";
import { ReviewNotesPanel } from "@/components/payment/verification/ReviewNotesPanel";
import {
  PAYMENT_DECISION_LABELS,
  availableDecisions,
  evaluatePaymentDecision,
  formatPaymentAmount,
  gatewayVerificationNotice,
  organizerPaymentStatusLabel,
  isOrganizerGatewayPayment,
  paymentMethodLabel,
  type PaymentDecision,
} from "@/lib/payment";
import type { PaymentReviewDetail } from "@/services/payment/paymentVerification.functions";
import { ReviewCopy } from "./RegistrationReviewView";

export function ReviewPaymentCard({
  detail,
  pending,
  decision,
  onDecisionChange,
  onDecide,
  onSaveReview,
  refundSection,
}: {
  detail: PaymentReviewDetail;
  pending: boolean;
  decision: PaymentDecision | null;
  onDecisionChange: (value: PaymentDecision | null) => void;
  onDecide: (decision: PaymentDecision, note: string | null) => void;
  onSaveReview: (notes: string | null) => void;
  refundSection: ReactNode;
}) {
  const p = detail.payment;
  const gateway = isOrganizerGatewayPayment(p);
  const evaluation = decision ? evaluatePaymentDecision(p.status, decision) : null;
  const meta = [
    ["Order ID", p.providerOrderId],
    ["Payment ID", p.providerPaymentId],
    ["Gateway status", p.providerStatus],
    ["Attempts", p.attemptCount === null ? null : String(p.attemptCount)],
    ["Failure reason", p.failureReason],
  ].filter((pair): pair is [string, string] => Boolean(pair[1]));
  return (
    <>
      <div className="review-amount">
        <strong>{formatPaymentAmount(p.amount, p.currency)}</strong>
        <CenterPill
          tone={
            p.status === "approved" ? "success" : p.status === "rejected" ? "danger" : "warning"
          }
        >
          {p.status === "approved" ? <Check className="size-4" /> : null}
          {organizerPaymentStatusLabel(p.status, p)}
        </CenterPill>
      </div>
      <p className="review-meta">
        {gateway ? gatewayVerificationNotice(p.status, p) : paymentMethodLabel(p.method)}
        {p.paidAt || p.verifiedAt ? (
          <>
            {" "}
            ·{" "}
            <time dateTime={p.paidAt ?? p.verifiedAt ?? undefined}>
              {new Date(p.paidAt ?? p.verifiedAt ?? "").toLocaleString()}
            </time>
          </>
        ) : null}
      </p>
      {gateway ? (
        <>
          {refundSection}
          {meta.length ? (
            <details className="review-gateway">
              <summary>
                Gateway details
                <ChevronDown />
              </summary>
              <dl className="review-kv">
                {meta.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <span>{value}</span>
                      {label.includes("ID") ? (
                        <ReviewCopy value={value} label={`Copy ${label.toLowerCase()}`} />
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          ) : null}
        </>
      ) : (
        <div className="space-y-4">
          {p.utr ? <p className="text-muted-foreground text-sm">UTR: {p.utr}</p> : null}
          {p.payerNote ? <p>{p.payerNote}</p> : null}
          <ProofViewer url={detail.proofUrl} alt="Submitted payment proof" />
          <div className="flex flex-wrap gap-2">
            {availableDecisions(p.status).map((value) => (
              <Button
                key={value}
                variant={value === "approve" ? "default" : "outline"}
                disabled={pending}
                onClick={() => onDecisionChange(value)}
              >
                {PAYMENT_DECISION_LABELS[value]}
              </Button>
            ))}
          </div>
          <details className="review-gateway">
            <summary>
              Review notes
              <ChevronDown />
            </summary>
            <ReviewNotesPanel
              internalNotes={p.internalNotes}
              pending={pending}
              onSave={onSaveReview}
            />
          </details>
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
