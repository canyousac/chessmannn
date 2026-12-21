// Phase 8.5 — the organizer refund surface inside the payment review panel.
//
// This is the only component that talks to the Phase 8.4 server workflow, and it
// talks to it exactly as designed:
//
//   * `listPaymentRefunds` provides the history; the summary is derived from
//     those rows by `summarizeRefunds`, never stored or recomputed here.
//   * `requestPaymentRefund` executes the refund. The browser sends integer
//     minor units, a reason and an idempotency key; the server locks the payment
//     row, re-validates the amount and calls the provider.
//   * No provider call, no payment-status write, no registration-status write
//     happens on the client. A refund leaves both statuses untouched by design.
//
// The idempotency key is minted once per dialog session, so a retried submit
// reaches the SAME refund instead of sending money twice.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { logTechnicalError, toUserMessage } from "@/lib/errors/user-error";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { RefundDialog } from "./RefundDialog";
import { RefundHistory, type RefundHistoryItem } from "./RefundHistory";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatRefundAmount,
  organizerRefundCategoryLabel,
  refundActionView,
  toMinorUnits,
  type PaymentMethod,
  type PaymentProviderId,
  type PaymentStatus,
  type RefundStatus,
  type RefundablePaymentFacts,
} from "@/lib/payment";
import {
  listPaymentRefunds,
  reconcilePaymentRefund,
  requestPaymentRefund,
} from "@/services/payment/refund.functions";

export interface PaymentRefundSectionProps {
  paymentId: string;
  /** Major units (rupees), exactly as the payment projection exposes it. */
  amount: number;
  currency: string;
  status: PaymentStatus;
  provider: string;
  method: string;
  /** True when the signed-in organizer may refund (owner/admin). Server re-checks. */
  authorized: boolean;
  /** Lets the panel refresh the payment timeline after a refund is recorded. */
  onRefunded?: () => void;
  /** Compact review summary; audit entries live in the shared Activity list. */
  compact?: boolean;
}

interface RefundOutcome {
  status: RefundStatus;
  amountMinor: number;
  currency: string;
  needsReconciliation: boolean;
  message: string | null;
}

export function PaymentRefundSection({
  paymentId,
  amount,
  currency,
  status,
  provider,
  method,
  authorized,
  onRefunded,
  compact = false,
}: PaymentRefundSectionProps) {
  const qc = useQueryClient();
  const listFn = useServerFn(listPaymentRefunds);
  const refundFn = useServerFn(requestPaymentRefund);
  const reconcileFn = useServerFn(reconcilePaymentRefund);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [checkMessage, setCheckMessage] = useState<{ text: string; error: boolean } | null>(null);
  const checkInFlight = useRef(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<RefundOutcome | null>(null);
  // Guards a second submit from the same click burst; the server is idempotent
  // per key, this simply keeps the UI honest.
  const inFlight = useRef(false);
  const idempotencyKey = useRef<string | null>(null);

  const refundsQuery = useQuery({
    queryKey: ["payment-refunds", paymentId],
    queryFn: () => listFn({ data: { payment_id: paymentId } }),
  });

  const payment: RefundablePaymentFacts = useMemo(
    () => ({
      status,
      provider: provider as PaymentProviderId,
      method: method as PaymentMethod,
      amount: toMinorUnits(amount),
      currency,
    }),
    [status, provider, method, amount, currency],
  );

  const items: readonly RefundHistoryItem[] = useMemo(() => {
    const rows = refundsQuery.data ?? [];
    return rows.map((row) => ({
      id: row.id,
      amount: toMinorUnits(row.amount),
      currency: row.currency,
      status: row.status,
      reason: row.reason,
      attempt: row.attempt,
      providerRefundId: row.provider_refund_id,
      requestedAt: row.created_at,
      decidedAt: row.decided_at,
    }));
  }, [refundsQuery.data]);

  const action = useMemo(
    () => refundActionView(payment, items, { authorized }),
    [payment, items, authorized],
  );
  const summary = action.summary;

  const mutation = useMutation({
    mutationFn: (input: { amountMinor: number; reason: string; internalNote: string | null }) =>
      refundFn({
        data: {
          payment_id: paymentId,
          amount_minor: input.amountMinor,
          currency: summary.currency,
          reason: input.reason,
          internal_note: input.internalNote,
          ...(idempotencyKey.current ? { idempotency_key: idempotencyKey.current } : {}),
        },
      }),
    onSuccess: (result) => {
      setOutcome({
        status: result.status,
        amountMinor: result.amountMinor,
        currency: result.currency,
        needsReconciliation: result.needsReconciliation,
        message: result.error?.message ?? null,
      });
      if (result.status === "failed") {
        setErrorMessage(result.error?.message ?? "The refund could not be completed.");
        toast.error("Refund failed");
        return;
      }
      setDialogOpen(false);
      setErrorMessage(null);
      idempotencyKey.current = null;
      toast.success(
        result.status === "succeeded" ? "Refund completed" : "Refund submitted to the provider",
      );
      void qc.invalidateQueries({ queryKey: ["payment-refunds", paymentId] });
      void qc.invalidateQueries({ queryKey: ["payment-inbox"] });
      onRefunded?.();
    },
    onError: (error: unknown) => {
      const message = toUserMessage(error, "The refund could not be completed. Please try again.");
      logTechnicalError("payment.refund", error);
      setErrorMessage(message);
      setOutcome(null);
      toast.error(message);
    },
    onSettled: () => {
      inFlight.current = false;
      void refundsQuery.refetch();
    },
  });

  const openDialog = useCallback(() => {
    idempotencyKey.current = `cm_ui_${paymentId}_${Date.now().toString(36)}`;
    setErrorMessage(null);
    setDialogOpen(true);
  }, [paymentId]);

  const submit = useCallback(
    (input: { amountMinor: number; reason: string; internalNote: string | null }) => {
      if (inFlight.current || mutation.isPending) return;
      inFlight.current = true;
      mutation.mutate(input);
    },
    [mutation],
  );

  const checkStatus = useCallback(
    async (refundId: string) => {
      if (checkInFlight.current) return;
      checkInFlight.current = true;
      setCheckingId(refundId);
      setCheckMessage(null);
      try {
        const result = await reconcileFn({ data: { refund_id: refundId } });
        const view = refundCheckMessage(result.check);
        setCheckMessage(view);
        if (view.error) toast.error(view.text);
        else toast.success(view.text);
        if (result.check === "succeeded" || result.check === "failed") {
          void qc.invalidateQueries({ queryKey: ["payment-inbox"] });
          onRefunded?.();
        }
      } catch (error: unknown) {
        logTechnicalError("payment.refund.reconcile", error);
        const text =
          "The refund status could not be checked. It is still processing — try again in a few minutes.";
        setCheckMessage({ text, error: true });
        toast.error(text);
      } finally {
        checkInFlight.current = false;
        setCheckingId(null);
        void refundsQuery.refetch();
      }
    },
    [reconcileFn, qc, onRefunded, refundsQuery],
  );

  return (
    <section aria-label="Refunds" className="space-y-3">
      <div
        className={
          compact ? "review-refund-line" : "flex flex-wrap items-center justify-between gap-2"
        }
      >
        {compact ? (
          <div>
            <small>Refundable</small>
            <strong>
              {refundsQuery.isPending
                ? "Loading…"
                : refundsQuery.isError
                  ? "Unavailable"
                  : formatRefundAmount(summary.remainingRefundableAmount, summary.currency)}
            </strong>
          </div>
        ) : (
          <h3 className="type-subheadline font-semibold">Refunds</h3>
        )}
        {action.canRefund ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={mutation.isPending || refundsQuery.isError || refundsQuery.isPending}
            onClick={openDialog}
          >
            Refund payment
          </Button>
        ) : null}
      </div>

      {refundsQuery.isLoading ? (
        <Skeleton className="h-20 w-full" />
      ) : (
        <>
          {compact ? null : (
            <dl className="grid gap-2 sm:grid-cols-2">
              <SummaryValue
                label="Paid"
                value={formatRefundAmount(summary.originalAmount, summary.currency)}
              />
              <SummaryValue
                label="Refunded"
                value={formatRefundAmount(summary.successfulRefundAmount, summary.currency)}
              />
              <SummaryValue
                label="Refund in progress"
                value={formatRefundAmount(summary.inFlightRefundAmount, summary.currency)}
              />
              <SummaryValue
                label="Remaining refundable"
                value={formatRefundAmount(summary.remainingRefundableAmount, summary.currency)}
              />
              <SummaryValue
                label="Refund state"
                value={organizerRefundCategoryLabel(summary.category)}
              />
            </dl>
          )}

          {action.canRefund ? null : (
            <p className="text-muted-foreground type-subheadline">{action.message}</p>
          )}

          {outcome ? (
            <p
              role="status"
              className={
                outcome.status === "failed"
                  ? "text-destructive type-subheadline"
                  : "type-subheadline font-medium"
              }
            >
              {outcome.status === "succeeded"
                ? `Refund of ${formatRefundAmount(outcome.amountMinor, outcome.currency)} completed.`
                : outcome.status === "failed"
                  ? (outcome.message ?? "The provider refused this refund.")
                  : `Refund of ${formatRefundAmount(outcome.amountMinor, outcome.currency)} submitted. The provider will confirm it${outcome.needsReconciliation ? " and it will be reconciled automatically" : ""}.`}
            </p>
          ) : null}

          {refundsQuery.isError ? (
            <p role="alert" className="text-destructive type-subheadline">
              The refund history could not be loaded.
            </p>
          ) : (
            <>
              {checkMessage ? (
                <p
                  role="status"
                  className={
                    checkMessage.error
                      ? "text-destructive type-subheadline"
                      : "type-subheadline font-medium"
                  }
                >
                  {checkMessage.text}
                </p>
              ) : null}
              {compact ? (
                authorized && provider === "payu" ? (
                  items
                    .filter((item) => item.status === "processing" && item.providerRefundId)
                    .map((item) => (
                      <Button
                        key={item.id}
                        variant="outline"
                        size="sm"
                        disabled={checkingId !== null}
                        onClick={() => void checkStatus(item.id)}
                      >
                        {checkingId === item.id ? "Checking…" : "Check refund status"}
                      </Button>
                    ))
                ) : null
              ) : (
                <RefundHistory
                  items={items}
                  onCheckStatus={authorized && provider === "payu" ? checkStatus : undefined}
                  checkingId={checkingId}
                />
              )}
            </>
          )}
        </>
      )}

      <RefundDialog
        open={dialogOpen}
        payment={payment}
        refunds={items}
        remainingMinor={summary.remainingRefundableAmount}
        pending={mutation.isPending}
        errorMessage={errorMessage}
        onCancel={() => {
          if (mutation.isPending) return;
          idempotencyKey.current = null;
          setDialogOpen(false);
        }}
        onConfirm={submit}
      />
    </section>
  );
}

export function refundCheckMessage(
  check: "succeeded" | "failed" | "processing" | "unavailable" | "not_applicable",
): { text: string; error: boolean } {
  switch (check) {
    case "succeeded":
      return {
        text: "The provider confirmed this refund. It is now marked refunded.",
        error: false,
      };
    case "failed":
      return {
        text: "The provider reports this refund failed. It has been marked failed and was not retried.",
        error: true,
      };
    case "processing":
      return {
        text: "The provider is still processing this refund. Check again later.",
        error: false,
      };
    case "unavailable":
      return {
        text: "The provider did not give a clear answer. The refund is still processing — try again in a few minutes.",
        error: true,
      };
    default:
      return { text: "This refund is no longer processing.", error: false };
  }
}

function SummaryValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground type-caption-1">{label}</dt>
      <dd className="type-subheadline font-medium">{value}</dd>
    </div>
  );
}
