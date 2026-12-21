// Cashfree Phase 5 — the "you're back from checkout" banner on the status page.
//
// The provider return is only a hint: it carries no proof of payment. This
// component therefore never announces success on its own — it asks the server to
// re-verify with Cashfree (`syncCashfreeCheckout`), and refreshes the status page
// once the server-side truth changes.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { resolvePendingCopy } from "@/lib/payment";
import { syncCashfreeCheckout } from "@/services/payment/cashfreeCheckout.functions";

const TERMINAL = new Set(["paid", "already_paid", "failed", "not_configured", "unavailable"]);

export interface CashfreeReturnStatusProps {
  token: string;
  /** True when the status page already shows a confirmed registration. */
  confirmed: boolean;
}

export function CashfreeReturnStatus({ token, confirmed }: CashfreeReturnStatusProps) {
  const sync = useServerFn(syncCashfreeCheckout);
  const router = useRouter();

  const query = useQuery({
    queryKey: ["cashfree-checkout-sync", token],
    queryFn: () => sync({ data: { registrationToken: token } }),
    enabled: !confirmed,
    refetchInterval: (q) => (q.state.data && TERMINAL.has(q.state.data.result) ? false : 4_000),
    retry: false,
    staleTime: 0,
  });

  const paymentStatus = query.data?.paymentStatus ?? null;
  const result = query.data?.result ?? null;

  // Phase 7.7 — the same pending-recovery window the Registration Center uses,
  // so both surfaces say exactly the same thing about the same payment.
  const [pendingElapsedMs, setPendingElapsedMs] = useState(0);
  useEffect(() => {
    if (confirmed || paymentStatus === "approved" || paymentStatus === "rejected" || result) {
      if (result !== "pending") {
        setPendingElapsedMs(0);
        return;
      }
    }
    const startedAt = Date.now();
    const id = setInterval(() => setPendingElapsedMs(Date.now() - startedAt), 1_000);
    return () => clearInterval(id);
  }, [confirmed, paymentStatus, result]);

  // A verified payment changes the loader's data, so re-run the route loader.
  useEffect(() => {
    if (!confirmed && (paymentStatus === "approved" || query.data?.confirmed)) {
      void router.invalidate();
    }
  }, [confirmed, paymentStatus, query.data?.confirmed, router]);

  if (confirmed) return null;

  // Phase 7.6 — the `?payment=cashfree` marker alone must never pin the payer in
  // a confirming state: a terminal server-side result ends the wait immediately.
  if (query.data?.paymentStatus === "rejected") {
    return (
      <Alert variant="destructive" className="no-print">
        <AlertCircle aria-hidden="true" className="size-4" />
        <AlertTitle>Payment failed</AlertTitle>
        <AlertDescription>
          {query.data.failureReason ??
            "The payment was not completed. You can try again from your registration link, or contact the organizer."}
        </AlertDescription>
      </Alert>
    );
  }

  if (query.data?.result === "no_order") {
    return (
      <Alert className="no-print">
        <AlertCircle aria-hidden="true" className="size-4" />
        <AlertTitle>No payment was started</AlertTitle>
        <AlertDescription>
          We could not find a payment for this registration. You can pay from your registration
          link, or contact the organizer.
        </AlertDescription>
      </Alert>
    );
  }

  if (paymentStatus === "approved") {
    return (
      <Alert className="no-print">
        <CheckCircle2 aria-hidden="true" className="size-4" />
        <AlertTitle>Payment received</AlertTitle>
        <AlertDescription>
          We have your payment. This page will update as soon as your place is confirmed.
        </AlertDescription>
      </Alert>
    );
  }

  // Still pending. Never failed by elapsed time — only the wording changes, and
  // a safe manual re-check (server reconciliation only) becomes available.
  const pending = resolvePendingCopy(pendingElapsedMs);

  return (
    <Alert className="no-print">
      <Loader2 aria-hidden="true" className="size-4 animate-spin" />
      <AlertTitle>{pending.title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <span>{pending.description}</span>
        {pending.recovering ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={query.isFetching}
            onClick={() => {
              void query.refetch();
            }}
          >
            Check payment status
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
