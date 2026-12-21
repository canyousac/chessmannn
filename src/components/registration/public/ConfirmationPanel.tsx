// Phase 2.4 — confirmation screen shown after a successful submission.
// Phase 3.1 — also summarises the payment when one was recorded (ADR-0028 §8).

import { Link } from "@tanstack/react-router";
import { CheckCircle2, Info } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { PublicRegistrationSummary } from "@/lib/payment";
import type { ReviewRow } from "@/lib/registration/submission";
import type { PublicRegistrationReceipt } from "@/services/registration/publicRegistration.types";

export interface ConfirmationPanelProps {
  receipt: PublicRegistrationReceipt;
  tournamentName: string;
  /**
   * Derived registration + payment state. Always built from the live server
   * answer when one is available, so an organizer decision (approve / reject /
   * re-upload requested) is reflected on a plain page reload.
   */
  summary: PublicRegistrationSummary;
  /**
   * The answers exactly as reviewed before submission. Shown so the registrant
   * can see what was submitted without navigating back.
   */
  details?: readonly ReviewRow[];
}

export function ConfirmationPanel({
  receipt,
  tournamentName,
  summary,
  details,
}: ConfirmationPanelProps) {
  const waitlisted = summary.registrationStatus === "waitlisted";
  const payment = summary.payment;
  const rejected = payment?.paymentStatus === "rejected";

  return (
    <div className="space-y-6">
      <header className="space-y-3 text-center">
        <span className="bg-primary/10 mx-auto grid size-14 place-items-center rounded-full">
          <CheckCircle2 aria-hidden="true" className="text-primary size-8" />
        </span>
        <h2 className="text-2xl font-medium tracking-tight">Registration submitted</h2>
        <p className="text-muted-foreground text-sm">You&apos;re registered for</p>
        <p className="text-lg font-medium">{tournamentName}</p>
      </header>

      <Card className="rounded-2xl">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Registration summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground text-sm">Tournament</span>
            <span className="text-sm font-medium">{tournamentName}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground text-sm">Registration status</span>
            <Badge variant={waitlisted ? "secondary" : "outline"}>
              {summary.registrationStatusLabel}
            </Badge>
          </div>
          {payment ? (
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground text-sm">Payment status</span>
              <Badge variant={rejected ? "destructive" : "secondary"}>{payment.statusLabel}</Badge>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground text-sm">Reference number</span>
            <code className="bg-muted rounded px-2 py-1 text-sm font-medium tracking-widest">
              {receipt.reference}
            </code>
          </div>
          {waitlisted && receipt.waitlistPosition !== null ? (
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground text-sm">Waiting list position</span>
              <span className="text-sm font-medium">{receipt.waitlistPosition}</span>
            </div>
          ) : null}
          {details && details.length > 0 ? (
            <dl className="divide-border border-border divide-y border-t pt-1">
              {details.map((row) => (
                <div key={row.key} className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
                  <dt className="text-muted-foreground text-sm">{row.label}</dt>
                  <dd className="text-sm font-medium break-words sm:col-span-2">{row.display}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </CardContent>
      </Card>

      {payment ? (
        <Card className="rounded-2xl">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{payment.title}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground text-sm">Amount paid</span>
              <span className="text-sm font-medium">{payment.formattedAmount}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground text-sm">Payment status</span>
              <Badge variant={rejected ? "destructive" : "secondary"}>{payment.statusLabel}</Badge>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground text-sm">Payment reference</span>
              <code className="bg-muted rounded px-2 py-1 text-sm">{payment.reference}</code>
            </div>
            {payment.utr ? (
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground text-sm">UTR</span>
                <code className="bg-muted rounded px-2 py-1 text-sm">{payment.utr}</code>
              </div>
            ) : null}
            {payment.note ? (
              <div className="space-y-1 border-t pt-3">
                <p className="text-muted-foreground text-sm">Organizer note</p>
                <p className="text-sm whitespace-pre-wrap">{payment.note}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {receipt.duplicateNotice ? (
        <Alert>
          <Info aria-hidden="true" className="size-4" />
          <AlertTitle>We found similar registrations</AlertTitle>
          <AlertDescription>{receipt.duplicateNotice}</AlertDescription>
        </Alert>
      ) : null}

      <Alert>
        <Info aria-hidden="true" className="size-4" />
        <AlertTitle>What happens next</AlertTitle>
        <AlertDescription>
          <p>{payment ? payment.explanation : "The organizer will review your registration."}</p>
          <p>Keep your reference number — you will need it when contacting the organizer.</p>
          <p className="mt-2">
            <Link
              to="/status/$token"
              params={{ token: receipt.registrationToken }}
              className="font-medium underline underline-offset-4"
            >
              Track your registration status
            </Link>
          </p>
        </AlertDescription>
      </Alert>

      {receipt.confirmationMessage ? (
        <Card className="rounded-2xl">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">A message from the organizer</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm whitespace-pre-wrap">
              {receipt.confirmationMessage}
            </p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
