// Phase 3.1 — the public payment step (ADR-0028 §8).
// Phase 3.2 — composed from the public payment experience components: the QR
// panel (zoom, full screen, copy UPI ID / amount / reference) and the proof
// uploader (preview, replace, validation).
//
// Presentation only: the engine decides whether payment is due, how much and
// what proof is acceptable. The screenshot is uploaded straight into the private
// `payment-proofs` bucket under this registration's own prefix, then the path is
// recorded through the anonymous payment server function.
//
// Manual (`qr_upi`) tournaments: no gateway redirect and no automated
// extraction — an organizer reads the screenshot by hand.
//
// Phase 5 — when the resolved requirement is a `gateway` method, this step
// renders the hosted-checkout panel INSTEAD of the manual uploader.

import type { ReactNode } from "react";
import { useState } from "react";
import { AlertCircle, ArrowLeft } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CashfreeCheckoutPanel } from "@/components/payment/CashfreeCheckoutPanel";
import { PayuCheckoutPanel } from "@/components/payment/PayuCheckoutPanel";
import { PaymentProofUploader } from "@/components/payment/PaymentProofUploader";
import { PaymentQrPanel } from "@/components/payment/PaymentQrPanel";
import { EntryFeeSummary } from "@/components/payment/EntryFeeSummary";
import { supabase } from "@/integrations/supabase/client";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobilePayment } from "@/components/registration/public/mobile/MobilePayment";
import type { ReviewRow } from "@/lib/registration/submission";
import {
  evaluateProofRateLimit,
  formatRetryAfter,
  needsPaymentReupload,
  proofObjectPath,
} from "@/lib/payment";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

export interface PaymentStepProps {
  context: PublicPaymentContext;
  submitting: boolean;
  error: string | null;
  onSubmit: (input: { screenshotPath: string; utr: string | null; notes: string | null }) => void;
  onSkip: () => void;
  /** Optional Step 2 → Step 1 navigation. Answers are preserved by the route. */
  onBack?: () => void;
  /** Read-only recap of the Step 1 answers, rendered in the right column. */
  detailsSlot?: ReactNode;
  /** Required for hosted checkout (gateway) tournaments only. */
  registrationToken?: string;
  /**
   * Phase 6.3 P0 #2 — true when the payer has come back from the provider (or
   * re-opened the page with a payment already in flight). The checkout panel
   * then opens in its "confirming your payment" state instead of a fresh Pay
   * CTA, so nobody is nudged into paying twice.
   */
  returnedFromGateway?: boolean;
  /** Recap rows for the mobile layout, from `buildReviewRows`. */
  detailRows?: readonly ReviewRow[];
}

export function PaymentStep({
  context,
  submitting,
  error,
  onSubmit,
  onSkip,
  onBack,
  detailsSlot,
  registrationToken,
  returnedFromGateway = false,
  detailRows = [],
}: PaymentStepProps) {
  const isMobile = useIsMobile();
  const [issues, setIssues] = useState<readonly string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [attempts, setAttempts] = useState<readonly number[]>([]);

  const { requirement, instructions } = context;

  // The organizer asked for a new screenshot: the registration is still active,
  // only the proof is missing again.
  const reuploadRequested =
    context.payment !== null &&
    needsPaymentReupload(context.payment.status, {
      reuploadRequestedAt: context.payment.reuploadRequestedAt,
      hasScreenshot: context.payment.hasScreenshot,
    });

  // Phones use the approved mobile payment layout for the manual (proof upload)
  // path. Gateway checkout and the "nothing due" states keep the existing UI.
  const useMobileLayout = isMobile && requirement.required && requirement.requiresProofUpload;

  const qrUrl =
    instructions?.qrImagePath != null
      ? supabase.storage.from(context.qrBucket).getPublicUrl(instructions.qrImagePath).data
          .publicUrl
      : null;

  async function handleSubmit(input: { file: File; utr: string | null; notes: string | null }) {
    // Client-side half of the shared limiter; the server enforces the same rule.
    const limit = evaluateProofRateLimit(attempts, Date.now());
    setAttempts(limit.attempts);
    if (!limit.allowed) {
      setIssues([
        `Too many payment submissions. Please wait ${formatRetryAfter(limit.retryAfterMs)} and try again.`,
      ]);
      return;
    }

    setUploading(true);
    setIssues([]);
    try {
      const [organizationId, registrationToken] = context.uploadPrefix.split("/");
      const path = proofObjectPath({
        organizationId: organizationId!,
        registrationToken: registrationToken!,
        contentType: input.file.type,
      });
      // No upsert: the path already carries a timestamp, so every submission
      // writes a new object. Upsert would additionally require an UPDATE
      // policy on storage.objects, which anonymous registrants do not have —
      // that is what surfaced as "new row violates row-level security policy".
      const { error: uploadError } = await supabase.storage
        .from(context.proofBucket)
        .upload(path, input.file, { contentType: input.file.type, upsert: false });
      if (uploadError) throw new Error(uploadError.message);
      onSubmit({
        screenshotPath: path,
        utr: input.utr,
        notes: input.notes,
      });
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Could not upload the screenshot"]);
    } finally {
      setUploading(false);
    }
  }

  // One consistently positioned Back control for every payment state: always
  // at the top of the step, never repeated further down the page.
  const backControl = onBack ? (
    <div className="mb-5">
      <Button type="button" variant="outline" className="min-h-11" onClick={onBack}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        Back
      </Button>
    </div>
  ) : null;

  if (useMobileLayout) {
    return (
      <MobilePayment
        context={context}
        submitting={submitting || uploading}
        error={error}
        onSubmit={onSubmit}
        onBack={onBack}
        detailRows={detailRows}
      />
    );
  }

  if (!requirement.required) {
    return (
      <div>
        {backControl}
        <Card className="rounded-2xl">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">No payment required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-muted-foreground text-sm">{requirement.reason}</p>
            <div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-end">
              <Button type="button" className="min-h-11" onClick={onSkip}>
                Continue
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!requirement.ready) {
    return (
      <div>
        {backControl}
        <div className="space-y-4">
          <Alert>
            <AlertCircle aria-hidden="true" className="size-4" />
            <AlertTitle>Payment is not available yet</AlertTitle>
            <AlertDescription>
              {requirement.reason} Your registration has been saved — please contact the organizer
              to arrange the {requirement.formattedAmount} entry fee.
            </AlertDescription>
          </Alert>
          <div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-end">
            <Button type="button" variant="outline" className="min-h-11" onClick={onSkip}>
              Continue without paying
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Phase 5 — a hosted-checkout (gateway) tournament NEVER shows the manual
  // screenshot uploader: the payer goes to the provider's secure checkout and
  // the payment is confirmed server-side. The manual qr_upi flow below is
  // untouched and stays in charge of every manual tournament.
  if (requirement.method === "gateway") {
    if (!context.gateway.enabled || !registrationToken) {
      return (
        <div>
          {backControl}
          <div className="space-y-4">
            <Alert>
              <AlertCircle aria-hidden="true" className="size-4" />
              <AlertTitle>Online payment is not available yet</AlertTitle>
              <AlertDescription>
                Your registration has been saved — please contact the organizer to arrange the{" "}
                {requirement.formattedAmount} entry fee.
              </AlertDescription>
            </Alert>
            <div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-end">
              <Button type="button" variant="outline" className="min-h-11" onClick={onSkip}>
                Continue
              </Button>
            </div>
          </div>
        </div>
      );
    }

    // Phase 6.5 P2 #2 — no outer heading here: the checkout panel already
    // renders its own state-aware title and description. Back lives at the top
    // of the step, so the panel does not render one of its own.
    return (
      <div>
        {backControl}
        <div className="space-y-6">
          {context.gateway.provider === "payu" ? (
            <PayuCheckoutPanel
              context={context}
              registrationToken={registrationToken}
              returned={returnedFromGateway}
              // No intermediate pay screen: submitting the form hands the
              // registrant straight to PayU. Coming back from PayU does not
              // re-open checkout.
              autoStart={!returnedFromGateway}
              onSkip={onSkip}
            />
          ) : (
            <CashfreeCheckoutPanel
              context={context}
              registrationToken={registrationToken}
              returned={returnedFromGateway}
              onSkip={onSkip}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      {backControl}
      <div className="space-y-6">
        {reuploadRequested ? (
          <Alert>
            <AlertCircle aria-hidden="true" className="size-4" />
            <AlertTitle>A new payment screenshot is needed</AlertTitle>
            <AlertDescription className="whitespace-pre-wrap">
              {context.payment?.verificationNote?.trim()
                ? context.payment.verificationNote
                : "The organizer could not read your previous screenshot."}{" "}
              Your registration is still active — please upload a clearer screenshot below.
            </AlertDescription>
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" className="size-4" />
            <AlertTitle>Payment could not be recorded</AlertTitle>
            <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
          </Alert>
        ) : null}

        <header className="space-y-1.5">
          <h2 className="text-2xl font-medium tracking-tight sm:text-3xl">
            Payment &amp; additional details
          </h2>
          <p className="text-muted-foreground text-sm">
            Complete your registration by paying the entry fee.
          </p>
        </header>

        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className="space-y-5">
            <EntryFeeSummary context={context} />
            <PaymentQrPanel context={context} qrUrl={qrUrl} />
          </div>

          <div className="space-y-5">
            <PaymentProofUploader
              busy={submitting || uploading}
              allowPayLater={context.allowPayLater}
              externalIssues={issues}
              onSubmit={(input) => void handleSubmit(input)}
              onSkip={onSkip}
            />
            {detailsSlot}
          </div>
        </div>
      </div>
    </div>
  );
}
