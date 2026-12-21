// Full-page registration review workspace.
//
// Reference presentation only; the existing guarded mutations and payment
// ownership resolution remain authoritative.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toastError } from "@/lib/errors/toast";
import { usePaymentFirst } from "@/components/registration/center/usePaymentFirst";
import type { RegistrationAnswers } from "@/lib/registration/validation";
import {
  confirmRegistration,
  getConfirmationState,
} from "@/services/registration/registrationConfirmation.functions";
import {
  getRegistrationDetail,
  type RegistrationDetail,
  reviewRegistration,
  updateRegistrationAnswers,
} from "@/services/registration/registrationInbox.functions";

import { RegistrationReviewView } from "./RegistrationReviewView";
import { ReviewPaymentCard } from "./ReviewPaymentCard";
import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { OrganizerPhotoViewProvider } from "@/components/registration/RegistrationPhotoField";
import { availableActions, canEditAnswers } from "@/lib/registration/inbox";
import type { RegistrationStatus } from "@/services/registration/registration.types";
import { PaymentRefundSection } from "@/components/payment/verification/PaymentRefundSection";
import { useOrganization } from "@/hooks/useOrganization";
import type { PaymentDecision } from "@/lib/payment";
import {
  decidePayment,
  getPaymentReview,
  savePaymentReview,
} from "@/services/payment/paymentVerification.functions";

import { resolveEntryPaymentId } from "@/lib/registration/eventEntryView";
import { RejectDialog } from "@/components/registration/inbox/RejectDialog";

export interface RegistrationReviewWorkspaceProps {
  registrationId: string;
  /** Tournament the registration belongs to — drives the payment-first banner. */
  tournamentId?: string | undefined;
}

export function RegistrationReviewWorkspace({
  registrationId,
  tournamentId,
}: RegistrationReviewWorkspaceProps) {
  const qc = useQueryClient();
  const detailFn = useServerFn(getRegistrationDetail);
  const reviewOne = useServerFn(reviewRegistration);
  const saveAnswers = useServerFn(updateRegistrationAnswers);
  const confirmationFn = useServerFn(getConfirmationState);
  const confirmFn = useServerFn(confirmRegistration);

  const [reject, setReject] = useState<{ to: string } | null>(null);
  const [decision, setDecision] = useState<PaymentDecision | null>(null);
  const { organization } = useOrganization();
  const canRefund = organization?.role === "owner" || organization?.role === "admin";

  const paymentReviewFn = useServerFn(getPaymentReview);
  const decidePaymentFn = useServerFn(decidePayment);
  const savePaymentReviewFn = useServerFn(savePaymentReview);

  const detailQuery = useQuery({
    queryKey: ["registration-detail", registrationId],
    queryFn: () => detailFn({ data: { registration_id: registrationId } }),
  });

  const confirmationQuery = useQuery({
    queryKey: ["registration-confirmation", registrationId],
    queryFn: () => confirmationFn({ data: { registration_id: registrationId } }),
  });

  // Tournament entries of an event registration carry no payment of their own:
  // the parent owns it, so review (and refund) act on the parent's payment.
  const paymentId = resolveEntryPaymentId(
    detailQuery.data?.registration.payment_id ?? null,
    detailQuery.data?.parent ?? null,
  );

  const refresh = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["registration-workspace"] }),
      qc.invalidateQueries({ queryKey: ["registration-inbox"] }),
      qc.invalidateQueries({ queryKey: ["registration-detail"] }),
      qc.invalidateQueries({ queryKey: ["registration-confirmation"] }),
      qc.invalidateQueries({ queryKey: ["registrations"] }),
    ]);
  }, [qc]);

  const paymentReview = useQuery({
    queryKey: ["payment-review", paymentId],
    queryFn: () => {
      if (!paymentId) throw new Error("No payment recorded");
      return paymentReviewFn({ data: { payment_id: paymentId } });
    },
    enabled: paymentId !== null,
  });

  const paymentDecision = useMutation({
    mutationFn: (input: { decision: PaymentDecision; note: string | null }) => {
      if (!paymentId) throw new Error("No payment recorded");
      return decidePaymentFn({
        data: { payment_id: paymentId, decision: input.decision, note: input.note },
      });
    },
    onSuccess: async () => {
      toast.success("Payment updated");
      setDecision(null);
      await refresh();
      await qc.invalidateQueries({ queryKey: ["payment-review"] });
    },
    onError: (error: unknown) => toastError(error, "Could not update the payment"),
  });

  const paymentNotes = useMutation({
    mutationFn: (notes: string | null) => {
      if (!paymentId) throw new Error("No payment recorded");
      return savePaymentReviewFn({ data: { payment_id: paymentId, internal_notes: notes } });
    },
    onSuccess: async () => {
      toast.success("Notes saved");
      await qc.invalidateQueries({ queryKey: ["payment-review"] });
    },
    onError: (error: unknown) => toastError(error, "Could not save the notes"),
  });

  const reviewMutation = useMutation({
    mutationFn: (input: { to: string; note: string | null; undoTo?: RegistrationStatus }) =>
      reviewOne({
        data: {
          registration_id: registrationId,
          to_status: input.to as never,
          note: input.note,
        },
      }),
    onSuccess: async (result, input) => {
      toast.success(
        `Registration updated` + (result.promoted > 0 ? ` · ${result.promoted} promoted` : ""),
        input.undoTo && result.promoted === 0
          ? {
              action: {
                label: "Undo",
                onClick: () => reviewMutation.mutate({ to: input.undoTo ?? "pending", note: null }),
              },
            }
          : undefined,
      );
      setReject(null);
      await refresh();
    },
    onError: (error: unknown) => toastError(error, "The update could not be saved."),
  });

  const confirmMutation = useMutation({
    mutationFn: (id: string) => confirmFn({ data: { registration_id: id, note: null } }),
    onSuccess: async (result) => {
      toast.success(`Registration confirmed · ${result.registrationNumber}`);
      await refresh();
    },
    onError: (error: unknown) => toastError(error, "The registration could not be confirmed."),
  });

  const saveMutation = useMutation({
    mutationFn: (answers: RegistrationAnswers) =>
      saveAnswers({
        data: {
          registration_id: registrationId,
          answers: answers as Record<string, unknown>,
        },
      }),
    onSuccess: async () => {
      toast.success("Registration updated");
      await refresh();
    },
    onError: (error: unknown) => toastError(error, "The changes could not be saved."),
  });

  const paymentFirst = usePaymentFirst(tournamentId);
  const pending = reviewMutation.isPending || saveMutation.isPending || confirmMutation.isPending;

  if (detailQuery.isError)
    return (
      <div role="alert" className="space-y-3">
        <p>Could not load this registration.</p>
        <Button variant="outline" onClick={() => void detailQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (!detailQuery.data)
    return (
      <div className="space-y-3">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  const detail = detailQuery.data;
  const payment = paymentReview.data ?? null;
  const act = (to: string, requiresNote: boolean) => {
    if (requiresNote || to === "rejected") setReject({ to });
    else {
      const target = availableActions(detail.registration.status).find(
        (action) => action.to === to,
      );
      const reversible =
        target &&
        ["pending", "waitlisted"].includes(detail.registration.status) &&
        ["pending", "waitlisted"].includes(target.to) &&
        ["waitlist", "reopen"].includes(target.reason) &&
        availableActions(target.to).some((action) => action.to === detail.registration.status);
      reviewMutation.mutate({
        to,
        note: null,
        ...(reversible ? { undoTo: detail.registration.status } : {}),
      });
    }
  };
  return (
    <>
      <RegistrationReviewView
        detail={detail}
        confirmation={confirmationQuery.data ?? null}
        payment={payment}
        pending={pending}
        paymentFirst={paymentFirst}
        onAction={act}
        onConfirm={() => confirmMutation.mutate(registrationId)}
        answersSection={
          detail.fields.some((field) => !field.system) ? (
            <ReviewAnswers
              key={registrationId}
              detail={detail}
              pending={pending}
              onSave={(answers) => saveMutation.mutate(answers)}
            />
          ) : null
        }
        paymentSection={
          paymentId === null ? (
            <p className="text-muted-foreground">No payment is recorded for this registration.</p>
          ) : paymentReview.isError ? (
            <div role="alert">
              <p>Could not load the payment.</p>
              <Button variant="outline" onClick={() => void paymentReview.refetch()}>
                Try again
              </Button>
            </div>
          ) : !payment ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <ReviewPaymentCard
              detail={payment}
              pending={paymentDecision.isPending || paymentNotes.isPending}
              decision={decision}
              onDecisionChange={setDecision}
              onDecide={(next, note) => paymentDecision.mutate({ decision: next, note })}
              onSaveReview={(notes) => paymentNotes.mutate(notes)}
              refundSection={
                <PaymentRefundSection
                  compact
                  paymentId={payment.payment.id}
                  amount={payment.payment.amount}
                  currency={payment.payment.currency}
                  status={payment.payment.status}
                  provider={payment.payment.provider}
                  method={payment.payment.method}
                  authorized={canRefund}
                  onRefunded={() => {
                    void paymentReview.refetch();
                    void refresh();
                  }}
                />
              }
            />
          )
        }
      />

      <RejectDialog
        open={reject !== null}
        count={1}
        pending={reviewMutation.isPending}
        onOpenChange={(open) => {
          if (!open) setReject(null);
        }}
        onConfirm={(reason) => {
          if (reject) reviewMutation.mutate({ to: reject.to, note: reason });
        }}
      />
    </>
  );
}

function ReviewAnswers({
  detail,
  pending,
  onSave,
}: {
  detail: RegistrationDetail;
  pending: boolean;
  onSave: (answers: RegistrationAnswers) => void;
}) {
  const [answers, setAnswers] = useState<RegistrationAnswers>(
    detail.registration.answers as RegistrationAnswers,
  );
  const [dirty, setDirty] = useState(false);
  const editable = canEditAnswers(detail.registration.status);
  return (
    <div className="space-y-4 pt-4">
      <OrganizerPhotoViewProvider>
        <RegistrationFormRenderer
          fields={detail.fields.filter((field) => !field.system)}
          answers={answers}
          disabled={!editable || pending}
          onChange={(key, value) => {
            setAnswers((previous) => ({ ...previous, [key]: value }));
            setDirty(true);
          }}
        />
      </OrganizerPhotoViewProvider>
      {editable && dirty ? (
        <Button disabled={pending} onClick={() => onSave(answers)}>
          Save answers
        </Button>
      ) : null}
    </div>
  );
}
