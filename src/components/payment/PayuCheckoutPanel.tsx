// Phase 9.2 — PayU hosted-checkout handoff panel.
//
// Presentation only. The server builds the whole PayU form (amount, txnid,
// hash); this panel only POSTs it to PayU. Successful initiation means
// "redirecting to PayU", never "payment successful" — that is decided
// server-side in Phase 9.3.

import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, CheckCircle2, Loader2, Lock } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PAYU_IN_PROGRESS_MESSAGE } from "@/lib/payment/gatewayMessages";
import { startPayuCheckout } from "@/services/payment/payuCheckout.functions";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

export interface PayuCheckoutPanelProps {
  context: PublicPaymentContext;
  registrationToken: string;
  /**
   * True when the registrant has just come back from PayU. The handoff must
   * NEVER auto-start then, or a returning registrant is bounced straight back
   * into a second checkout attempt.
   */
  returned?: boolean;
  /**
   * Hand off to PayU as soon as the panel mounts, so a paid registration goes
   * from "Complete Registration" to PayU's page without an extra pay screen.
   * The button remains as the retry path when the handoff fails.
   */
  autoStart?: boolean;
  onSkip?: () => void;
}

/** Submits a server-built form to PayU in the same tab. */
export function submitPayuForm(actionUrl: string, fields: Record<string, string>): void {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = actionUrl;
  form.style.display = "none";
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

export function PayuCheckoutPanel({
  context,
  registrationToken,
  returned = false,
  autoStart = false,
  onSkip,
}: PayuCheckoutPanelProps) {
  const start = useServerFn(startPayuCheckout);
  const [error, setError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const [alreadyPaid, setAlreadyPaid] = useState(context.payment?.status === "approved");
  const [inProgress, setInProgress] = useState(false);
  const inFlight = useRef(false);

  const mutation = useMutation({
    mutationFn: () => start({ data: { registrationToken } }),
    onSuccess: (result) => {
      if (!result.ok) {
        inFlight.current = false;
        setError(result.message);
        return;
      }
      if (result.alreadyPaid) {
        setAlreadyPaid(true);
        return;
      }
      if (result.inProgress) {
        // Same attempt already with PayU: no second checkout, just status.
        inFlight.current = false;
        setInProgress(true);
        return;
      }
      if (!result.actionUrl || !result.fields) {
        inFlight.current = false;
        setError("The payment could not be opened. Please try again in a moment.");
        return;
      }
      setRedirecting(true);
      submitPayuForm(result.actionUrl, result.fields);
    },
    onError: () => {
      inFlight.current = false;
      setError("The payment could not be started. Please try again.");
    },
  });

  const busy = mutation.isPending || redirecting;

  function handlePay() {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    setError(null);
    setInProgress(false);
    mutation.mutate();
  }

  // Auto-handoff: exactly once per mount, and never for a registrant who has
  // just come back from PayU or whose payment is already settled.
  const autoStarted = useRef(false);
  const shouldAutoStart = autoStart && !returned && !alreadyPaid;
  useEffect(() => {
    if (!shouldAutoStart || autoStarted.current) return;
    autoStarted.current = true;
    handlePay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldAutoStart]);

  // While the automatic handoff is in flight there is nothing for the
  // registrant to do, so the panel shows progress instead of a pay button.
  const handingOff = shouldAutoStart && busy && error === null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {alreadyPaid
            ? "Payment already received"
            : handingOff
              ? "Opening secure payment"
              : "Pay the entry fee online"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {alreadyPaid ? (
          <Alert>
            <CheckCircle2 aria-hidden="true" className="size-4" />
            <AlertTitle>Nothing left to pay</AlertTitle>
            <AlertDescription>
              This registration&apos;s payment has already been confirmed.
            </AlertDescription>
          </Alert>
        ) : handingOff ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Taking you to PayU&apos;s secure page to pay {context.requirement.formattedAmount}…
          </p>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">
              Entry fee:{" "}
              <span className="text-foreground font-medium">
                {context.requirement.formattedAmount}
              </span>
              . You will be taken to PayU&apos;s secure page to complete the payment.
            </p>
            {context.gateway.mode === "test" ? (
              <p className="text-muted-foreground text-xs">Test mode — no real money is charged.</p>
            ) : null}
            {inProgress ? (
              <Alert>
                <Loader2 aria-hidden="true" className="size-4" />
                <AlertTitle>Waiting for PayU</AlertTitle>
                <AlertDescription>{PAYU_IN_PROGRESS_MESSAGE}</AlertDescription>
              </Alert>
            ) : null}
            {error ? (
              <Alert variant="destructive">
                <AlertCircle aria-hidden="true" className="size-4" />
                <AlertTitle>Payment could not be started</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-end">
              <Button type="button" className="min-h-11" onClick={handlePay} disabled={busy}>
                {busy ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <Lock aria-hidden="true" className="size-4" />
                )}
                {redirecting
                  ? "Redirecting to PayU…"
                  : mutation.isPending
                    ? "Checking payment…"
                    : inProgress
                      ? "Check payment status"
                      : `Pay ${context.requirement.formattedAmount}`}
              </Button>
              {onSkip && context.allowPayLater && !busy ? (
                <Button type="button" variant="ghost" className="min-h-11" onClick={onSkip}>
                  I&apos;ll pay later
                </Button>
              ) : null}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
