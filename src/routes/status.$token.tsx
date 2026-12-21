// Phase 4 — the registrant-facing status page.
//
// Public route: no auth gate, SSR on, keyed by the registration's unguessable
// public token. Registration and payment facts are resolved on the server before
// this route renders; the route only presents the public-safe snapshots.

import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CashfreeReturnStatus } from "@/components/payment/CashfreeReturnStatus";
import RegistrationStatusDesign from "@/components/registration/public/status/RegistrationStatusDesign";
import { RegistrationRejectedCard } from "@/components/registration/public/RegistrationRejectedCard";
import { CommunityWhatsapp } from "@/components/registration/public/CommunityWhatsapp";
import { resolvePublicRegistrationOutcome, resumePaymentPath } from "@/lib/registration";
import { canCompletePayment } from "@/lib/registration/completePayment";
import {
  canDirectCheckout,
  useDirectGatewayCheckout,
} from "@/components/payment/useDirectGatewayCheckout";
import {
  CompletePaymentScreen,
  GatewayResumeScreen,
} from "@/components/payment/CompletePaymentScreen";
import {
  formatCompletePaymentDate,
  showsManualPaymentReview,
} from "@/lib/payment/completePaymentScreen";
import { Skeleton } from "@/components/ui/skeleton";
import { loadPublicStatusPageData } from "@/services/registration/publicStatusPage.loader";
import { publicFormBrandingQueryOptions } from "@/services/registration/publicFormBranding.queries";
import { getPublicEventBranding } from "@/services/events/eventBranding.functions";
import { OrganizerContact } from "@/components/registration/public/OrganizerContact";

const DESCRIPTION =
  "Track your chess tournament registration: payment, organizer review and final confirmation.";

export const Route = createFileRoute("/status/$token")({
  // `?payment=cashfree` is how the gateway returns a payer here. It is a hint
  // only: the payment itself is verified server-side before anything changes.
  // `?from=` is the same-origin registration path the registrant arrived from,
  // used only to offer "Register another player".
  validateSearch: (search: Record<string, unknown>): { payment?: "cashfree"; from?: string } => {
    const out: { payment?: "cashfree"; from?: string } = {};
    if (search["payment"] === "cashfree") out.payment = "cashfree";
    const from = search["from"];
    if (typeof from === "string" && /^\/(register|event)\/[\w\-/?=&.%]*$/.test(from)) {
      out.from = from;
    }
    return out;
  },

  loader: ({ params }) => loadPublicStatusPageData(params.token),
  staleTime: 0,
  pendingMs: 0,
  pendingComponent: StatusPageLoading,
  head: () => ({
    meta: [
      { title: "Registration status — ChessManager" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Registration status — ChessManager" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  errorComponent: () => <Unavailable />,
  notFoundComponent: () => <Unavailable />,
  component: StatusPage,
});

function Shell({ children, bare = false }: { children: React.ReactNode; bare?: boolean }) {
  return (
    <main className="public-ui ticket-page mx-auto w-full max-w-2xl space-y-6 p-4 sm:p-6">
      <h1 className={bare ? "sr-only" : "text-2xl font-medium tracking-tight"}>
        Registration status
      </h1>
      {children}
    </main>
  );
}

function Unavailable() {
  return (
    <Shell>
      <Card>
        <CardContent className="text-muted-foreground space-y-4 p-6 text-sm">
          <p>This status link is not available. Please check the link the organizer sent you.</p>
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/">Go home</Link>
          </Button>
        </CardContent>
      </Card>
    </Shell>
  );
}

function StatusPageLoading() {
  return (
    <Shell>
      <Card>
        <CardContent
          role="status"
          aria-label="Loading registration status"
          aria-busy="true"
          className="flex flex-col gap-4 p-6"
        >
          <Skeleton className="h-5 w-2/5" aria-hidden="true" />
          <Skeleton className="h-8 w-3/5" aria-hidden="true" />
          <Skeleton className="h-4 w-full" aria-hidden="true" />
          <Skeleton className="h-12 w-full" aria-hidden="true" />
        </CardContent>
      </Card>
    </Shell>
  );
}

function StatusPage() {
  const loaderData = Route.useLoaderData();
  const status = loaderData.status;
  const ctx = loaderData.paymentContext;
  const { token } = Route.useParams();
  const { payment, from } = Route.useSearch();
  const registerPath = status?.registerPath ?? "";
  const formToken = /^\/register\/([\w-]+)$/.exec(registerPath)?.[1] ?? "";
  const eventSlug = /^\/register\/event\/([\w-]+)$/.exec(registerPath)?.[1] ?? "";
  const hostQuery = useQuery({
    ...publicFormBrandingQueryOptions(formToken),
    enabled: formToken.length >= 8,
  });
  const eventHostQuery = useQuery({
    queryKey: ["public-event-branding", eventSlug],
    queryFn: () => getPublicEventBranding({ data: { slug: eventSlug } }),
    enabled: eventSlug.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  const hostData = hostQuery.data ?? eventHostQuery.data;
  const organizerContact = hostData
    ? {
        name: hostData.host.name || status?.organization?.name || null,
        phone: hostData.host.phone || null,
        email: hostData.host.email || null,
      }
    : null;
  const router = useRouter();

  // Derived from the authoritative server payload — never from localStorage.
  const outcome = status
    ? resolvePublicRegistrationOutcome({
        registrationStatus: status.status,
        paymentStatus: status.paymentStatus,
        paymentMethod: status.paymentMethod,
        confirmationState: status.confirmation.state,
        registrationNumber: status.registrationNumber,
      })
    : "pending";

  // Both public-safe server snapshots are resolved by the loader before this
  // component renders, so payment context cannot lag behind the status view.
  const directCheckout = useDirectGatewayCheckout();
  const [openingPay, setOpeningPay] = useState(false);
  const rejectionNote = ctx?.payment?.verificationNote ?? null;

  const requirement = ctx?.requirement ?? null;
  const payHref = status
    ? resumePaymentPath(status.paymentRegisterPath, status.paymentToken)
    : null;
  const canPay = status
    ? canCompletePayment({
        registrationStatus: status.status,
        feeRequired: requirement?.required === true,
        paymentStatus: status.paymentStatus,
        paymentMethod: status.paymentMethod,
      })
    : false;
  const payAction =
    canPay && payHref && requirement
      ? {
          formattedAmount: requirement.formattedAmount,
          href: payHref,
          pending: directCheckout.redirecting,
          // Straight to the provider; the payment step is only a fallback.
          onPay: canDirectCheckout(ctx)
            ? async () => {
                const ok =
                  ctx && status ? await directCheckout.go(ctx, status.paymentToken) : false;
                if (!ok && typeof window !== "undefined") window.location.assign(payHref);
              }
            : undefined,
        }
      : null;

  if (!status) return <Unavailable />;

  const returningFromGateway = payment === "cashfree";
  const gatewayBanner = returningFromGateway ? (
    <CashfreeReturnStatus
      token={status?.paymentToken ?? token}
      confirmed={outcome === "confirmed"}
    />
  ) : null;

  // Confirmed registrations get the premium pass; in-progress registrations
  // continue to the shared payment/status card below.
  if (outcome === "confirmed") {
    return (
      <RegistrationStatusDesign
        status={status}
        token={token}
        registerAgainHref={from ?? null}
        organizerContact={organizerContact}
        banner={gatewayBanner}
        onRefresh={async () => {
          await router.invalidate();
        }}
      />
    );
  }

  // A final organizer rejection: same visual language, destructive tone.
  if (outcome === "rejected") {
    return (
      <Shell bare>
        {gatewayBanner}
        <RegistrationRejectedCard
          status={status}
          organizerName={status.organization?.name ?? null}
          logoUrl={status.organization?.logoUrl ?? null}
          note={rejectionNote}
        />
        <CommunityWhatsapp
          url={status.communityWhatsappUrl}
          body="Stay connected for event updates, announcements and featured events."
        />
        <p className="text-muted-foreground no-print text-center text-xs">
          Keep this link — it is the only way to check your status. Contact the organizer if
          anything looks wrong.
        </p>
        <OrganizerContact contact={organizerContact} className="no-print" />
      </Shell>
    );
  }

  // PayU checkout started but not completed (dropped or came back): the same
  // "Complete your payment" screen the registration page shows.
  const venue = status.venue
    ? [status.venue.name, status.venue.address].filter(Boolean).join(", ")
    : null;
  if (
    canPay &&
    ctx &&
    canDirectCheckout(ctx) &&
    ctx.gateway.provider === "payu" &&
    status.paymentMethod === "gateway" &&
    (status.paymentStatus === "submitted" ||
      status.paymentStatus === "rejected" ||
      status.paymentStatus === "pending_verification")
  ) {
    return (
      <GatewayResumeScreen
        context={ctx}
        registrationToken={status.paymentToken}
        onBack={() => {
          if (typeof window !== "undefined") window.history.back();
        }}
        extra={{
          organizationName: status.organization?.name ?? ctx.instructions?.organizationName ?? null,
          tournamentName: status.tournamentName ?? ctx.registration.tournamentName,
          tournamentSubtitle: status.eventName,
          dateLabel: formatCompletePaymentDate(status.schedule?.startDate),
          venueLabel: venue,
          participantName: status.playerName,
          submittedAt: status.submittedAt,
          organizerContact,
        }}
      />
    );
  }

  // Every due payment uses the shared card. PayU retries above get the hosted
  // resume adapter; other gateway and manual checkouts reuse their current handoff.
  if (ctx && payAction) {
    return (
      <CompletePaymentScreen
        payKind={ctx.requirement.method === "gateway" ? "payu" : "manual"}
        organizationName={status.organization?.name ?? ctx.instructions?.organizationName ?? null}
        reference={ctx.registration.reference}
        tournamentName={status.tournamentName ?? ctx.registration.tournamentName}
        tournamentSubtitle={status.eventName}
        dateLabel={formatCompletePaymentDate(status.schedule?.startDate)}
        venueLabel={venue}
        participantName={status.playerName}
        submittedAt={status.submittedAt}
        formattedAmount={ctx.requirement.formattedAmount}
        currency={ctx.requirement.currency}
        paying={openingPay}
        detailsToken={status.paymentToken}
        organizerContact={organizerContact}
        onBack={() => {
          if (typeof window !== "undefined") window.history.back();
        }}
        onPay={() => {
          setOpeningPay(true);
          if (payAction.onPay) payAction.onPay();
          else if (typeof window !== "undefined") window.location.assign(payAction.href);
        }}
      />
    );
  }

  // QR / bank-transfer proof sent and waiting for the organizer: the same
  // screen in its "Payment under review" stage. Display only.
  if (
    ctx &&
    showsManualPaymentReview({
      outcome,
      paymentStatus: status.paymentStatus,
      paymentMethod: status.paymentMethod,
    })
  ) {
    return (
      <CompletePaymentScreen
        payKind="manual"
        stage="review"
        organizationName={status.organization?.name ?? ctx.instructions?.organizationName ?? null}
        reference={ctx.registration.reference}
        tournamentName={status.tournamentName ?? ctx.registration.tournamentName}
        tournamentSubtitle={status.eventName}
        dateLabel={formatCompletePaymentDate(status.schedule?.startDate)}
        venueLabel={venue}
        participantName={status.playerName}
        submittedAt={status.submittedAt}
        proofSubmittedAt={ctx.payment?.submittedAt ?? null}
        formattedAmount={ctx.requirement.formattedAmount}
        currency={ctx.requirement.currency}
        paying={false}
        detailsToken={status.paymentToken}
        organizerContact={organizerContact}
        communityWhatsappUrl={status.communityWhatsappUrl}
        onBack={() => {
          if (typeof window !== "undefined") window.history.back();
        }}
        onRefresh={async () => {
          await router.invalidate();
        }}
      />
    );
  }

  const paymentReview =
    showsManualPaymentReview({
      outcome,
      paymentStatus: status.paymentStatus,
      paymentMethod: status.paymentMethod,
    }) || status.confirmation.state === "awaiting_verification";
  const registrationReview = !paymentReview && !canPay;

  // All remaining in-progress states share the same responsive card layout.
  return (
    <CompletePaymentScreen
      payKind={status.paymentMethod === "gateway" ? "payu" : "manual"}
      stage="review"
      reviewKind={registrationReview ? "registration" : "payment"}
      organizationName={status.organization?.name ?? null}
      reference={ctx?.registration.reference ?? "Registration"}
      tournamentName={status.tournamentName}
      tournamentSubtitle={status.eventName}
      dateLabel={formatCompletePaymentDate(status.schedule?.startDate)}
      venueLabel={venue}
      participantName={status.playerName}
      submittedAt={status.submittedAt}
      proofSubmittedAt={ctx?.payment?.submittedAt ?? null}
      formattedAmount={ctx?.requirement.formattedAmount ?? "No payment required"}
      currency={ctx?.requirement.currency ?? ""}
      paying={false}
      detailsToken={status.paymentToken}
      organizerContact={organizerContact}
      communityWhatsappUrl={status.communityWhatsappUrl}
      onBack={() => {
        if (typeof window !== "undefined") window.history.back();
      }}
      onRefresh={async () => {
        await router.invalidate();
      }}
    />
  );
}
