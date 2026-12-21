// Phase 3.2 — the QR panel of the public payment experience (ADR-0028 §8).
//
// Presentation only: every value is server-resolved and arrives through
// PublicPaymentContext. The QR image carries two floating actions (expand,
// download) and the image itself opens the fullscreen viewer, which also
// carries a download. The image is prefetched into a blob so the download
// click stays synchronous (iOS Safari drops user activation after an await).

import { QrCode } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/payment/CopyButton";
import { PaymentQrImage } from "@/components/payment/PaymentQrImage";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

export interface PaymentQrPanelProps {
  context: PublicPaymentContext;
  /** Public URL of the organizer QR image, when one is configured. */
  qrUrl: string | null;
}

export function PaymentQrPanel({ context, qrUrl }: PaymentQrPanelProps) {
  const { requirement, instructions, registration } = context;
  const organizationName = instructions?.organizationName ?? "the organizer";

  const alt = `UPI QR code for ${organizationName}`;
  const mobileNumber = instructions?.mobileNumber ?? null;

  return (
    <Card className="rounded-2xl">
      <CardHeader className="gap-1 pb-3">
        <CardTitle className="type-callout font-semibold">Scan &amp; pay</CardTitle>
        <p className="text-muted-foreground type-caption-1">PhonePe · Google Pay · Paytm · BHIM</p>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {qrUrl ? (
          <PaymentQrImage
            qrUrl={qrUrl}
            alt={alt}
            reference={registration.reference}
            amount={requirement.formattedAmount}
            caption={instructions?.upiId ?? organizationName}
          />
        ) : (
          <div className="text-muted-foreground flex items-center gap-2 type-subheadline">
            <QrCode aria-hidden="true" className="size-4" />
            No QR image was provided — use the UPI ID below.
          </div>
        )}

        <dl className="type-subheadline">
          {mobileNumber ? (
            <div className="flex items-center justify-between gap-3 py-1.5">
              <dt className="text-muted-foreground">UPI mobile</dt>
              <dd className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium">{mobileNumber}</span>
                <CopyButton label="Copy UPI mobile number" value={mobileNumber} />
              </dd>
            </div>
          ) : null}
          {instructions?.upiId ? (
            <div className="flex items-center justify-between gap-3 py-1.5">
              <dt className="text-muted-foreground">UPI ID</dt>
              <dd className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium">{instructions.upiId}</span>
                <CopyButton label="Copy UPI ID" value={instructions.upiId} />
              </dd>
            </div>
          ) : null}
          {instructions?.accountHolderName ? (
            <div className="flex items-center justify-between gap-3 py-1.5">
              <dt className="text-muted-foreground">Account holder</dt>
              <dd className="min-w-0 truncate text-right font-medium">
                {instructions.accountHolderName}
              </dd>
            </div>
          ) : null}
        </dl>

        {instructions && instructions.text.length > 0 ? (
          <section
            aria-label="Payment instructions"
            className="bg-muted/50 space-y-2 rounded-md p-3 type-caption-1"
          >
            {instructions.text.map((line, index) => (
              <p key={index} className="whitespace-pre-wrap">
                {line}
              </p>
            ))}
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
