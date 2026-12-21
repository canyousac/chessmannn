// Cashfree Phase 5 — the participant hosted-checkout panel.
//
// Presentation only. Every decision comes from elsewhere:
//   * the amount and the provider from the server-resolved requirement;
//   * the on-screen state from `resolveCheckoutState` (pure engine);
//   * the payment truth from the server (verified webhook / server-side
//     re-verification), polled through `syncCashfreeCheckout`.
//
// There is NO screenshot upload here, and the browser never claims success: a
// returning payer sees "confirming your payment" until the server says otherwise.

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Lock, ShieldCheck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { checkoutCtaLabel, resolveCheckoutState } from "@/lib/payment";
import {
  startCashfreeCheckout,
  syncCashfreeCheckout,
} from "@/services/payment/cashfreeCheckout.functions";
import type { PublicPaymentContext } from "@/services/payment/payment.types";
import { openCashfreeCheckout } from "./cashfree-sdk";

export interface CashfreeCheckoutPanelProps {
  context: PublicPaymentContext;
  registrationToken: string;
  /** True when the payer has just come back from the provider. */
  returned?: boolean;
  onBack?: () => void;
  /** Organizer opt-in escape hatch ("I'll pay later"). */
  onSkip?: () => void;
}

export function CashfreeCheckoutPanel({
  context,
  registrationToken,
  returned = false,
  onBack,
  onSkip,
}: CashfreeCheckoutPanelProps) {
  const [checkoutOpened, setCheckoutOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Phase 7.6 — bumped only by an explicit user press. It scopes the poll cache
  // to the current attempt so a previous attempt's terminal result cannot be
  // rendered over a newly started one. It never starts a payment by itself.
  const [attemptNonce, setAttemptNonce] = useState(0);
  // Phase 7.7 — how long this attempt has been observed as unresolved. Purely
  // presentational: it only switches the wait to the explained recovery copy,
  // and can never turn a pending payment into a failure.
  const [pendingElapsedMs, setPendingElapsedMs] = useState(0);

  const start = useServerFn(startCashfreeCheckout);
  const sync = useServerFn(syncCashfreeCheckout);

  const startMutation = useMutation({
    mutationFn: () => start({ data: { registrationToken } }),
    onSuccess: async (result) => {
      if (!result.ok) {
        setError(result.message);
        return;
      }
      if (result.alreadyPaid) {
        setCheckoutOpened(true);
        return;
      }
      if (!result.paymentSessionId) {
        setError("The payment could not be opened. Please try again in a moment.");
        return;
      }
      setCheckoutOpened(true);
      try {
        await openCashfreeCheckout(result.paymentSessionId, result.mode);
      } catch (err) {
        setCheckoutOpened(false);
        setError(err instanceof Error ? err.message : "The payment window could not be opened.");
      }
    },
    onError: () => setError("The payment could not be started. Please try again."),
  });

  const paymentStatus = context.payment?.status ?? null;

  // Server-side verification poll. Safe and idempotent: it re-reads Cashfree and
  // applies a terminal outcome through the same atomic function the webhook uses.
  // It never creates a payment attempt.
  const syncQuery = useQuery({
    queryKey: ["cashfree-checkout-sync", registrationToken, attemptNonce],
    queryFn: () => sync({ data: { registrationToken } }),
    enabled:
      context.gateway.enabled &&
      paymentStatus !== "approved" &&
      (returned || checkoutOpened || attemptNonce > 0),
    refetchInterval: (query) => {
      const status = query.state.data?.paymentStatus;
      const result = query.state.data?.result;
      if (status === "approved" || status === "rejected" || result === "no_order") return false;
      return 5_000;
    },
    refetchOnWindowFocus: true,
    retry: false,
    staleTime: 0,
  });

  const syncStatus = syncQuery.data?.paymentStatus ?? null;
  const syncResult = syncQuery.data?.result ?? null;

  useEffect(() => {
    const terminal =
      syncStatus === "approved" || syncStatus === "rejected" || syncResult === "no_order";
    if (!(returned || checkoutOpened) || terminal) {
      setPendingElapsedMs(0);
      return;
    }
    const startedAt = Date.now();
    const id = setInterval(() => setPendingElapsedMs(Date.now() - startedAt), 1_000);
    return () => clearInterval(id);
  }, [returned, checkoutOpened, attemptNonce, syncStatus, syncResult]);

  const state = resolveCheckoutState({
    paymentStatus,
    syncedPaymentStatus: syncStatus,
    syncResult,
    pendingElapsedMs,
    checkingStatus: syncQuery.isFetching,
    // While a freshly started attempt has no server truth yet, an older
    // `rejected` row must not overwrite it with a failure screen.
    ignoreStaleFailure: attemptNonce > 0 && syncQuery.data === undefined,
    registrationConfirmed:
      context.registration.status === "approved" || context.registration.status === "checked_in",
    starting: startMutation.isPending,
    checkoutOpened,
    returned,
    enabled: context.gateway.enabled,
    error,
  });

  useEffect(() => {
    if (syncQuery.data?.paymentStatus === "rejected") setCheckoutOpened(false);
  }, [syncQuery.data?.paymentStatus]);

  const failureReason = syncQuery.data?.failureReason ?? null;

  // Phase 6.5 P2 #3 — after a failure the alert and the retry CTA must be
  // reachable without scrolling on short mobile viewports, so the fee/reference
  // details drop below them on small screens. Desktop order is unchanged.
  const failed = state.phase === "failed" || error !== null;

  return (
    <Card className="rounded-2xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 type-callout">
          {state.phase === "paid" ? (
            <CheckCircle2 aria-hidden="true" className="text-primary size-5" />
          ) : state.busy ? (
            <Loader2 aria-hidden="true" className="size-5 animate-spin" />
          ) : (
            <Lock aria-hidden="true" className="size-5" />
          )}
          {state.title}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <p className="text-muted-foreground type-subheadline">{state.description}</p>

        <dl
          className={`rounded-xl border p-4 type-subheadline sm:order-none ${failed ? "order-last" : ""}`}
        >
          <div className="flex items-center justify-between gap-4 border-b pb-2">
            <dt className="text-muted-foreground">Entry fee</dt>
            <dd className="font-display text-lg font-bold">
              {context.requirement.formattedAmount}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 pt-2">
            <dt className="text-muted-foreground">Reference</dt>
            <dd className="font-mono type-caption-1">{context.registration.reference}</dd>
          </div>
        </dl>

        {failureReason && state.phase === "failed" ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" className="size-4" />
            <AlertTitle>Payment failed</AlertTitle>
            <AlertDescription className="whitespace-pre-wrap">{failureReason}</AlertDescription>
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" className="size-4" />
            <AlertTitle>Payment could not be started</AlertTitle>
            <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
          </Alert>
        ) : null}

        {state.canCheckStatus ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full"
            onClick={() => {
              // Server-authoritative re-check only: no order, no new attempt.
              void syncQuery.refetch();
            }}
          >
            Check payment status
          </Button>
        ) : null}

        {state.canPay ? (
          <Button
            type="button"
            className="min-h-11 w-full"
            disabled={startMutation.isPending}
            onClick={() => {
              setError(null);
              // Explicit user action — the only place an attempt is started.
              setAttemptNonce((n) => n + 1);
              startMutation.mutate();
            }}
          >
            {startMutation.isPending ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : null}
            {checkoutCtaLabel(state, context.requirement.formattedAmount)}
          </Button>
        ) : null}

        <p className="text-muted-foreground flex items-start gap-2 type-caption-1">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Payments are processed by Cashfree on their secure checkout. We never see your card, UPI
          PIN or bank credentials, and your registration is confirmed only after the payment is
          verified.
        </p>

        <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
          {onBack ? (
            <Button type="button" variant="outline" className="min-h-11" onClick={onBack}>
              <ArrowLeft aria-hidden="true" className="size-4" />
              Back
            </Button>
          ) : (
            <span />
          )}
          {onSkip && state.canPay && context.allowPayLater ? (
            <Button type="button" variant="ghost" className="min-h-11" onClick={onSkip}>
              I&apos;ll pay later
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
