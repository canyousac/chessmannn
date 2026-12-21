// The registration review body — extracted unchanged from `RegistrationDetailPanel`
// so the exact same sections, actions and wording can render either inside the
// existing side sheet (`variant="sheet"`) or on the full-page review workspace
// (`variant="page"`). No behaviour, data or business rule changes here.

import { useEffect, useMemo, useState } from "react";
import { QrCode } from "lucide-react";

import { registrationStatusPath } from "@/lib/registration/public-link";

import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { OrganizerPhotoViewProvider } from "@/components/registration/RegistrationPhotoField";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { FieldValue } from "@/lib/registration/fieldTypes";
import { availableActions, canEditAnswers, registrationReference } from "@/lib/registration/inbox";
import { formatPaymentAmount } from "@/lib/payment/settings";
import {
  organizerPaymentMethodLabel,
  organizerPaymentStatusLabel,
} from "@/lib/payment/organizerWording";
import type { PaymentStatus } from "@/lib/payment/types";
import type { RegistrationAnswers } from "@/lib/registration/validation";
import type { ConfirmationStateResult } from "@/services/registration/registrationConfirmation.functions";
import type { RegistrationDetail } from "@/services/registration/registrationInbox.functions";

import { DuplicateReportCard } from "./DuplicateReportCard";
import { StatusBadge } from "./InboxBadges";
import { RegistrationConfirmationCard } from "./RegistrationConfirmationCard";
import { RegistrationLifecycle } from "./RegistrationLifecycle";
import { RegistrationTimeline } from "./RegistrationTimeline";

export type RegistrationDetailVariant = "sheet" | "page";

export interface RegistrationDetailBodyProps {
  detail: RegistrationDetail;
  pending: boolean;
  onAction: (to: string, requiresNote: boolean) => void;
  onSaveAnswers: (answers: RegistrationAnswers) => void;
  onResolveDuplicate?: () => void;
  onOpenPayment?: (reference: string) => void;
  paymentFirst: boolean;
  confirmation: ConfirmationStateResult | null;
  confirmationLoading: boolean;
  onConfirm?: () => void;
  variant?: RegistrationDetailVariant;
}

export function RegistrationDetailBody({
  detail,
  pending,
  onAction,
  onSaveAnswers,
  onResolveDuplicate,
  onOpenPayment,
  paymentFirst,
  confirmation,
  confirmationLoading,
  onConfirm,
  variant = "sheet",
}: RegistrationDetailBodyProps) {
  const registration = detail.registration;
  const actions = useMemo(() => availableActions(registration.status), [registration.status]);
  const editable = canEditAnswers(registration.status);
  const reference = registrationReference(registration);
  const paymentStatus = registration.payment_status;
  // Phase 7.4 — method-aware payment line. Registration status stays separate
  // (it is rendered by the header badge and the Registration section).
  const paymentMethodFacts = {
    provider: registration.payment_provider,
    method: registration.payment_method,
  };
  const paymentSummary =
    paymentStatus === null
      ? null
      : [
          organizerPaymentStatusLabel(paymentStatus as PaymentStatus, paymentMethodFacts),
          registration.payment_method === "gateway"
            ? null
            : organizerPaymentMethodLabel(paymentMethodFacts),
          registration.payment_amount === null
            ? null
            : formatPaymentAmount(
                registration.payment_amount,
                registration.payment_currency ?? "INR",
              ),
        ]
          .filter((part): part is string => part !== null)
          .join(" · ");

  const [answers, setAnswers] = useState<RegistrationAnswers>(
    registration.answers as RegistrationAnswers,
  );
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setAnswers(registration.answers as RegistrationAnswers);
    setDirty(false);
  }, [registration.id, registration.answers]);

  const change = (key: string, value: FieldValue) => {
    setAnswers((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const isPage = variant === "page";
  const Header = isPage ? PageHeader : SheetHeader;
  const Title = isPage ? PageTitle : SheetTitle;
  const Description = isPage ? PageDescription : SheetDescription;

  return (
    <>
      <Header className="space-y-2 text-left">
        <Title className="flex flex-wrap items-center gap-2">
          {registration.full_name}
          <StatusBadge status={registration.status} paymentStatus={paymentStatus} />
        </Title>
        <Description>
          {reference} · submitted{" "}
          <time dateTime={registration.submitted_at}>
            {new Date(registration.submitted_at).toLocaleString()}
          </time>
          {detail.waitlistPosition !== null ? ` · waitlist #${detail.waitlistPosition}` : ""}
        </Description>
        {registration.public_token ? (
          <Button asChild type="button" size="sm" variant="outline" className="w-fit">
            <a
              href={registrationStatusPath(registration.public_token)}
              target="_blank"
              rel="noreferrer noopener"
            >
              <QrCode className="size-4" aria-hidden="true" />
              Pass / QR
            </a>
          </Button>
        ) : null}
      </Header>

      {paymentFirst && paymentStatus !== null && registration.status === "payment_pending" ? (
        <Alert>
          <AlertTitle>Payment-first approval</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              This tournament uses payment-first approval. Primary review happens in Payment Review
              — approving the payment approves the registration.
            </p>
            {onOpenPayment ? (
              <Button
                type="button"
                size="sm"
                className="min-h-11"
                onClick={() =>
                  onOpenPayment(registration.registration_number ?? registration.full_name)
                }
              >
                Open payment review
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {detail.duplicate ? (
        <DuplicateReportCard
          report={detail.duplicate}
          approveDisabled={pending}
          onApproveAnyway={() => onAction("approved", false)}
          {...(onResolveDuplicate ? { onResolve: onResolveDuplicate } : {})}
        />
      ) : null}

      <Section title="Player">
        <dl className="grid grid-cols-2 gap-3 type-subheadline">
          <Meta label="Name" value={registration.full_name} />
          <Meta label="Email" value={registration.email} />
          <Meta label="Phone" value={registration.phone} />
          <Meta
            label="Rating"
            value={registration.rating === null ? null : String(registration.rating)}
          />
          <Meta label="Federation" value={registration.federation} />
          <Meta label="Club" value={detail.club} />
        </dl>
      </Section>

      <Section title="Registration">
        <dl className="grid grid-cols-2 gap-3 type-subheadline">
          <Meta label="Reference" value={reference} />
          <Meta label="Registration number" value={registration.registration_number} />
          <Meta label="Source" value={registration.source} />
          <Meta label="Edits" value={String(registration.edit_count)} />
          <Meta
            label="Seat"
            value={
              detail.waitlistPosition === null ? "Seat" : `Waitlist #${detail.waitlistPosition}`
            }
          />
          <Meta label="Review note" value={registration.review_note} />
        </dl>
      </Section>

      <Section
        title="Payment"
        action={
          onOpenPayment && paymentStatus !== null ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              onClick={() =>
                onOpenPayment(registration.registration_number ?? registration.full_name)
              }
            >
              Open payment review
            </Button>
          ) : null
        }
      >
        <p className="type-subheadline">
          {paymentStatus === null
            ? "No payment is recorded for this registration."
            : paymentSummary}
        </p>
        {onConfirm ? (
          <RegistrationConfirmationCard
            state={confirmation}
            loading={confirmationLoading}
            pending={pending}
            onConfirm={onConfirm}
          />
        ) : null}
      </Section>

      <Section title="Timeline">
        <Tabs defaultValue="lifecycle">
          <TabsList>
            <TabsTrigger value="lifecycle">Lifecycle</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
            <TabsTrigger value="answers">Answers</TabsTrigger>
          </TabsList>

          <TabsContent value="lifecycle" className="pt-4">
            <RegistrationLifecycle detail={detail} />
          </TabsContent>

          <TabsContent value="history" className="pt-4">
            <RegistrationTimeline items={detail.timeline} />
          </TabsContent>

          <TabsContent value="answers" className="space-y-4 pt-4">
            <OrganizerPhotoViewProvider>
              <RegistrationFormRenderer
                fields={detail.fields}
                answers={answers}
                onChange={change}
                disabled={!editable || pending}
              />
            </OrganizerPhotoViewProvider>

            {editable ? (
              <div className="flex items-center gap-2">
                <Button
                  data-save-shortcut
                  type="button"
                  className="min-h-11"
                  disabled={!dirty || pending}
                  onClick={() => onSaveAnswers(answers)}
                >
                  {pending ? "Saving…" : "Save changes"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11"
                  disabled={!dirty || pending}
                  onClick={() => {
                    setAnswers(registration.answers as RegistrationAnswers);
                    setDirty(false);
                  }}
                >
                  Discard
                </Button>
              </div>
            ) : (
              <p className="text-muted-foreground type-subheadline">
                A decision has been recorded, so the answers are read-only.
              </p>
            )}
          </TabsContent>
        </Tabs>
      </Section>

      <Separator />

      <Section title="Actions">
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={`${action.to}-${action.reason}`}
              type="button"
              size="sm"
              className="min-h-11"
              variant={action.destructive ? "destructive" : "default"}
              disabled={pending}
              title={action.description}
              onClick={() => onAction(action.to, action.requiresNote)}
            >
              {action.label}
            </Button>
          ))}
          {actions.length === 0 ? (
            <p className="text-muted-foreground type-subheadline">
              No further decisions are available for this registration.
            </p>
          ) : null}
        </div>
      </Section>
    </>
  );
}

function PageHeader({ className, children }: { className?: string; children: React.ReactNode }) {
  return <header className={className}>{children}</header>;
}

function PageTitle({ className, children }: { className?: string; children: React.ReactNode }) {
  return <h2 className={`type-title-3 font-semibold ${className ?? ""}`}>{children}</h2>;
}

function PageDescription({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <p className={`text-muted-foreground type-subheadline ${className ?? ""}`}>{children}</p>;
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-muted-foreground type-caption-1 font-semibold tracking-wide uppercase">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Meta({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-muted-foreground type-caption-1 tracking-wide uppercase">{label}</dt>
      <dd className="break-words">{value ?? "—"}</dd>
    </div>
  );
}
