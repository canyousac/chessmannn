// Public event registration (Phase 3).
//
// One shareable event URL where a player registers ONCE and selects one or more
// eligible tournaments of the event. The submission fans out server-side into
// ordinary tournament-scoped registrations, so payment, review, numbering and
// the tournament pages keep behaving exactly as for a standalone entry.
//
// When an organizer has not published a combined event-level form, this page
// falls back to the Phase 2 chooser: a list linking to /register/{token}.
//
// Presentation follows a public event / ticket-discovery hierarchy: title,
// banner, metadata, about, information, tournament options, with a sticky
// registration panel on desktop and a bottom CTA bar on mobile.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { hasSubmittedProof } from "@/lib/payment/proofState";
import { rememberRegistrationInUrl } from "@/lib/registration/registrationUrl";
import { createSubmitLock, newSubmissionKey } from "@/lib/registration/submissionGuard";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  canDirectCheckout,
  useDirectGatewayCheckout,
} from "@/components/payment/useDirectGatewayCheckout";
import { useServerFn } from "@tanstack/react-start";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EventRegistrationConfirmation } from "@/components/registration/public/EventRegistrationConfirmation";
import { PaymentStep } from "@/components/registration/public/PaymentStep";
import { submitPublicPaymentProof } from "@/services/payment/publicPayment.functions";
import { publicPaymentQueryOptions } from "@/services/payment/publicPayment.queries";
import { isReturningFromGateway } from "@/lib/payment";
import { PublicEventHeader } from "@/components/registration/public/event/PublicEventHeader";
import { EventTitleRow } from "@/components/registration/public/event/EventTitleRow";
import { EventBanner } from "@/components/registration/public/event/EventBanner";
import { EventMetaRow } from "@/components/registration/public/event/EventMetaRow";
import {
  EventKeyInfo,
  type EventKeyInfoItem,
} from "@/components/registration/public/event/EventKeyInfo";
import { EventDescription } from "@/components/registration/public/event/EventDescription";
import {
  buildEventInformationRows,
  type EventInformationRow,
} from "@/components/registration/public/event/EventInformationPanel";
import { EventInfoList } from "@/components/registration/public/event/EventInfoList";
import { EventSummaryCard } from "@/components/registration/public/event/EventSummaryCard";
import { EventGallery } from "@/components/registration/public/event/EventGallery";

import { TournamentOptions } from "@/components/registration/public/event/TournamentOptions";
import { RegistrationCard } from "@/components/registration/public/event/RegistrationCard";
import { MobileRegistrationBar } from "@/components/registration/public/event/MobileRegistrationBar";
import { User2, Mail } from "lucide-react";
import { summarizeEventPricing } from "@/lib/registration/eventPricing";
import { registrationStatusPath } from "@/lib/registration/public-link";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  checkSelectionCount,
  describeSelectionRule,
  resolveSubmissionTournamentIds,
  toggleSelection,
} from "@/lib/registration/tournamentSelection";
import { withMandatoryEmail } from "@/lib/registration/mandatoryEmail";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import { buildReviewRows } from "@/lib/registration/submission";
import { emptyBranding, type EventRegistrationBranding } from "@/lib/events/registration-branding";
import { buildEventSocialMeta, eventSocialMetaTags } from "@/lib/events/social-meta";
import { eventRegistrationPath } from "@/lib/registration/public-link";
import { getPublicEventSocialMeta } from "@/services/events/eventSocialMeta.functions";

import { getPublicEventBranding } from "@/services/events/eventBranding.functions";
import { PublicEventLanding } from "@/components/registration/public/PublicEventLanding";
import { RegistrationCheckoutPage } from "@/components/registration/public/RegistrationCheckoutPage";
import { PublicPhotoUploadProvider } from "@/components/registration/RegistrationPhotoField";
import { buildEventLandingTarget, sharePublicPage } from "@/lib/registration/publicLandingTarget";
import { toast } from "sonner";
import { useRegistrationAnswers } from "@/components/registration/useRegistrationAnswers";
import { formatDirectoryAmount } from "@/lib/registration/directory";
import {
  describeEventRegistrationFailure,
  type EventRegistrationFailure,
} from "@/services/registration/publicEventRegistration.diagnostics";
import {
  submitPublicEventRegistration,
  type PublicEventRegistrationForm,
  type PublicEventRegistrationReceipt,
} from "@/services/registration/publicEventRegistration.functions";
import {
  publicEventRegistrationFormQueryOptions,
  publicEventRegistrationIndexQueryOptions,
} from "@/services/registration/publicEventRegistration.queries";
import type {
  PublicEventSummary,
  PublicEventFormSummary,
} from "@/services/registration/publicEventRegistration.functions";
import type { PublicRegistrationView } from "@/services/registration/publicRegistration.types";
import { publicAttendeesQueryOptions } from "@/services/registration/publicAttendees.queries";
import { publicFormBrandingQueryOptions } from "@/services/registration/publicFormBranding.queries";
import { publicRegistrationQueryOptions } from "@/services/registration/publicRegistration.queries";
import { useRegistrationCoupon } from "@/components/registration/public/useRegistrationCoupon";

export const Route = createFileRoute("/register/event/$slug")({
  // `r` + `step=payment` reopens the existing payment step for a registration
  // that skipped paying (the status page links here). Same flow, no new system.
  validateSearch: (
    search: Record<string, unknown>,
  ): { r?: string; step?: "payment"; new?: "1" } => {
    const out: { r?: string; step?: "payment"; new?: "1" } = {};
    if (typeof search["r"] === "string" && search["r"] !== "") out.r = search["r"];
    if (search["step"] === "payment") out.step = "payment";
    if (search["new"] === "1" || search["new"] === 1) out.new = "1";
    return out;
  },
  // Resolved server-side so social crawlers (which never run our JS) receive
  // the real event title, description and preview image in the HTML head.
  loader: ({ params }) => getPublicEventSocialMeta({ data: { slug: params.slug } }),
  head: ({ params, loaderData }) => ({
    meta: eventSocialMetaTags(loaderData ?? buildEventSocialMeta({ slug: params.slug })),
    links: [{ rel: "canonical", href: eventRegistrationPath(params.slug) }],
  }),
  component: PublicEventRegistrationRoute,
});

/** Thin route wrapper: the flow itself is reused by `/register/{slug}`. */
function PublicEventRegistrationRoute() {
  const { slug } = Route.useParams();
  const { r, new: newPlayer } = Route.useSearch();
  return (
    <PublicEventRegistrationPage
      slug={slug}
      // `?r=` alone (written after submission) also resumes, so a refresh
      // reloads the existing registration from the server instead of a new form.
      resumePaymentToken={newPlayer !== "1" && r ? r : null}
      newPlayer={newPlayer === "1"}
    />
  );
}

type Step = "Landing" | "Checkout" | "Payment" | "Confirmation";

/**
 * PlayerDetailsStep is shared with the per-tournament flow and only reads
 * `acceptingSubmissions` off the view, so the event form is adapted rather than
 * duplicated.
 */
function asRegistrationView(form: PublicEventRegistrationForm): PublicRegistrationView {
  return {
    acceptingSubmissions: form.acceptingSubmissions,
  } as unknown as PublicRegistrationView;
}

function LoadingState() {
  return (
    <div className="public-ui mx-auto max-w-5xl space-y-4 p-4 sm:p-6" aria-busy="true">
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="aspect-[5/2] w-full rounded-lg" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Skeleton className="h-64 w-full rounded-lg" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    </div>
  );
}

/** Definite, readable end state. Never an endless skeleton. */
function UnavailableState({ failure }: { failure: EventRegistrationFailure }) {
  return (
    <main className="public-ui mx-auto max-w-3xl p-6">
      <Alert variant="destructive">
        <AlertTitle>{failure.title}</AlertTitle>
        <AlertDescription>{failure.description}</AlertDescription>
      </Alert>
      <div className="pt-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/">Back to home</Link>
        </Button>
      </div>
    </main>
  );
}

/** Light product branding footer for the public page. */
function PublicEventFooter() {
  return (
    <footer className="text-muted-foreground border-t pt-4 text-xs">
      <p>
        Registration powered by ChessManager. Questions about this event go to the organizer above.
      </p>
    </footer>
  );
}

/** Scrolls to the Available Tournaments section — the existing selection UI. */
function scrollToTournaments() {
  if (typeof document === "undefined") return;
  document
    .getElementById("available-tournaments")
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * Shared page chrome: compact public header, centered desktop container and a
 * two-column hero (banner + summary card) that stacks below 1200px.
 */
function EventRegistrationShell({
  event,
  organizer,
  branding = emptyBranding,
  summary,
  children,
}: {
  event: PublicEventSummary;
  /** Organizer / academy line for the public header, when known. */
  organizer?: string | null;
  branding?: EventRegistrationBranding;
  /** Desktop-only card rendered beside the banner. */
  summary?: (rows: readonly EventInformationRow[]) => ReactNode;
  children: ReactNode;
}) {
  const rows = buildEventInformationRows(branding.details, event);

  return (
    <div className="public-ui">
      <PublicEventHeader title={event.name} organizer={organizer} />
      <main className="bg-background min-h-screen">
        <div className="desk:px-8 desk:pb-10 mx-auto max-w-[1280px] space-y-4 px-3 py-3 pb-28 sm:space-y-6 sm:px-6 sm:py-5">
          <EventTitleRow title={event.name} />

          <div className="desk:grid-cols-[minmax(0,1fr)_22rem] desk:gap-8 grid items-start gap-4">
            <EventBanner images={branding.hero} name={event.name} />
            {summary ? <div className="desk:block hidden">{summary(rows)}</div> : null}
          </div>

          <EventInfoList rows={rows} className="desk:hidden" />

          {children}
          <PublicEventFooter />
        </div>
      </main>
    </div>
  );
}

/**
 * Organizer / contact rows only. Date, time, duration, age, languages and
 * location already live in the hero summary card and the mobile list, so they
 * are deliberately not repeated here.
 */
function buildKeyInfo(form: PublicEventFormSummary | null): EventKeyInfoItem[] {
  const items: EventKeyInfoItem[] = [];
  if (form?.contact_name) {
    items.push({ icon: User2, label: "Organizer", value: form.contact_name });
  }
  if (form?.contact_email) {
    items.push({ icon: Mail, label: "Contact", value: form.contact_email });
  }
  return items;
}

/** Short, subtle facts for the category row: sections only. */
function buildMetaFacts(_event: PublicEventSummary, tournamentCount: number): string[] {
  const facts: string[] = [];
  if (tournamentCount > 0) {
    facts.push(`${tournamentCount} section${tournamentCount === 1 ? "" : "s"}`);
  }
  return facts;
}

/**
 * The event-level public registration flow. Exported so the canonical
 * `/register/{slug}` route can render it for an event registration slug without
 * duplicating any of the submission, selection or payment logic.
 */
export function PublicEventRegistrationPage({
  slug,
  resumePaymentToken = null,
  newPlayer = false,
}: {
  slug: string;
  /** Registration token of an existing, still-unpaid registration. */
  resumePaymentToken?: string | null;
  newPlayer?: boolean;
}) {
  const submit = useServerFn(submitPublicEventRegistration);
  const isMobile = useIsMobile();

  const [step, setStep] = useState<Step>(
    newPlayer ? "Checkout" : resumePaymentToken ? "Payment" : "Landing",
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [honeypot, setHoneypot] = useState("");
  const [receipt, setReceipt] = useState<PublicEventRegistrationReceipt | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // The event fee is owed on the parent registration created by the submission,
  // so the payment context is keyed by its token. The server decides whether
  // anything is due; this page only sequences the step.
  const registrationToken = receipt?.registrationToken ?? resumePaymentToken;
  const paymentQuery = useQuery(publicPaymentQueryOptions(registrationToken));
  const paymentContext = paymentQuery.data ?? null;

  // Reopened via `?r=`: once the server says proof is already in (or nothing
  // is owed), show the existing registration's status instead of a form.
  useEffect(() => {
    if (receipt || !resumePaymentToken || !paymentContext) return;
    if (hasSubmittedProof(paymentContext.payment) || !paymentContext.requirement.required) {
      window.location.replace(registrationStatusPath(resumePaymentToken));
    }
  }, [receipt, resumePaymentToken, paymentContext]);

  const formQuery = useQuery(publicEventRegistrationFormQueryOptions(slug));
  const authoritativeFormId = formQuery.data?.form?.id ?? null;
  const formToken = formQuery.data?.form?.public_token ?? "";
  const formBrandingQuery = useQuery({
    ...publicFormBrandingQueryOptions(formToken),
    enabled: Boolean(formToken),
  });
  const registrationViewQuery = useQuery({
    ...publicRegistrationQueryOptions(formToken),
    enabled: Boolean(formToken),
  });
  const attendeesQuery = useQuery(publicAttendeesQueryOptions(formToken));
  const brandingQuery = useQuery({
    queryKey: ["public-event-branding", slug, authoritativeFormId],
    queryFn: () => getPublicEventBranding({ data: { slug, formId: authoritativeFormId } }),
    staleTime: 60_000,
  });
  const branding = formBrandingQuery.data ?? brandingQuery.data ?? emptyBranding;

  const fields = useMemo(() => {
    if (!formQuery.data) return [];
    try {
      return normalizeFields(withMandatoryEmail(formQuery.data.fields));
    } catch {
      return [];
    }
  }, [formQuery.data]);
  const { answers, handleChange } = useRegistrationAnswers(fields);

  const tournamentOptions = formQuery.data?.tournaments ?? [];
  const submissionTournamentIds = resolveSubmissionTournamentIds(
    tournamentOptions,
    selectedIds,
    formQuery.data?.selection.mode !== "single",
  );
  const coupon = useRegistrationCoupon(formToken);

  // Double-submit guard: synchronous latch + one key per logical attempt.
  const submitLock = useRef(createSubmitLock());
  const submissionKey = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const directCheckout = useDirectGatewayCheckout();
  const submission = useMutation({
    mutationFn: () => {
      submissionKey.current ??= newSubmissionKey();
      return submit({
        data: {
          slug,
          tournamentIds: submissionTournamentIds,
          answers,
          website: honeypot,
          submissionKey: submissionKey.current,
        },
      });
    },
    onSettled: () => submitLock.current.release(),
    onSuccess: (result) => {
      submissionKey.current = null;
      setReceipt(result);
      rememberRegistrationInUrl(result.registrationToken);
      // No intermediate pay screen: a hosted-checkout fee goes straight to the
      // provider. Anything else (or any failure) shows the payment step.
      void (async () => {
        try {
          const ctx = await queryClient.fetchQuery(
            publicPaymentQueryOptions(result.registrationToken),
          );
          if (
            canDirectCheckout(ctx) &&
            (await directCheckout.go(
              ctx,
              result.registrationToken,
              coupon.application?.code ?? null,
            ))
          )
            return;
        } catch {
          /* fall through to the payment step */
        }
        setStep("Payment");
        if (typeof window !== "undefined") window.scrollTo({ top: 0 });
      })();
    },
  });

  const paymentMutation = useMutation({
    mutationFn: (input: { screenshotPath: string; utr: string | null; notes: string | null }) =>
      submitPublicPaymentProof({ data: { registrationToken: registrationToken!, ...input } }),
    onSuccess: () => {
      setPaymentError(null);
      // Resumed from the status page: go back there so the registrant sees the
      // authoritative payment state instead of a receipt we never loaded.
      if (!receipt && registrationToken) {
        window.location.assign(registrationStatusPath(registrationToken));
        return;
      }
      setStep("Confirmation");
    },
    onError: (error: Error) => {
      setPaymentError(error.message || "We could not record your payment. Please try again.");
    },
  });

  if (formQuery.isPending) return <LoadingState />;

  // The combined event form could not be read. A missing RPC (migration not
  // applied yet) still allows the Phase 2 chooser; anything else is reported.
  if (formQuery.error || !formQuery.data) {
    const failure = describeEventRegistrationFailure(formQuery.error);
    if (!failure.canFallBack) return <UnavailableState failure={failure} />;
    return <TournamentChooserFallback slug={slug} failure={failure} branding={branding} />;
  }

  const view = formQuery.data;
  const { event } = view;

  // No combined event-level form: keep the existing per-tournament chooser.
  if (view.form === null) {
    return <TournamentChooserFallback slug={slug} branding={branding} />;
  }

  // Mode and limit come from the organizer's configuration; the anonymous write
  // path re-checks both, so this is guidance rather than the only guard.
  const toggle = (tournamentId: string) => {
    setSelectedIds((current) => toggleSelection(view.selection, current, tournamentId));
  };

  const countCheck = checkSelectionCount(view.selection, submissionTournamentIds.length);
  // Nothing to pick when the event has no eligible tournaments: the checkout
  // shows player details only instead of an empty selection card.
  const hasSelectableTournaments = view.tournaments.length > 0;

  const pricing = summarizeEventPricing(view.tournaments);

  // Public landing page: the shareable first screen. "Register Now" hands over
  // to the unchanged Choose tournaments → Player details → Confirmation flow.
  if (step === "Landing") {
    const target = buildEventLandingTarget({
      event,
      form: view.form,
      branding,
      priceLabel: view.fee
        ? formatDirectoryAmount(view.fee.amount, view.fee.currency)
        : (pricing?.label ?? null),
      acceptingSubmissions: view.acceptingSubmissions,
      organizationName: registrationViewQuery.data?.organization.name,
    });
    return (
      <>
        <PublicEventLanding
          target={{ ...target, attendees: attendeesQuery.data }}
          onRegister={() => setStep("Checkout")}
          onShare={() => {
            void sharePublicPage(target.title).then((result) => {
              if (result === "copied") toast.success("Registration link copied");
            });
          }}
          onDirections={() => {
            if (target.directionsUrl) window.open(target.directionsUrl, "_blank", "noopener");
          }}
        />
      </>
    );
  }

  if (step === "Checkout") {
    const landing = buildEventLandingTarget({
      event,
      form: view.form,
      branding,
      priceLabel: view.fee
        ? formatDirectoryAmount(view.fee.amount, view.fee.currency)
        : (pricing?.label ?? null),
      acceptingSubmissions: view.acceptingSubmissions,
    });
    return (
      <div className="public-ui">
        <PublicPhotoUploadProvider formId={view.form?.id}>
          <RegistrationCheckoutPage
            eventLayout
            onBack={() => setStep("Landing")}
            backLabel="Back"
            target={{
              title: landing.title,
              bannerUrl: landing.bannerUrl,
              date: landing.date,
              time: landing.startTime,
            }}
            fields={fields}
            answers={answers}
            onChange={handleChange}
            honeypot={honeypot}
            onHoneypotChange={setHoneypot}
            tournamentSelection={
              hasSelectableTournaments
                ? {
                    config: view.selection,
                    tournaments: view.tournaments,
                    selectedIds: submissionTournamentIds,
                    onToggle: toggle,
                    countMessage: countCheck.message,
                    countOk: countCheck.ok,
                  }
                : null
            }
            eventFee={view.fee}
            terms={landing.terms}
            couponEnabled={view.couponEnabled && view.fee !== null}
            couponApplication={coupon.application}
            couponError={coupon.error}
            couponPending={coupon.pending}
            onApplyCoupon={coupon.apply}
            onRemoveCoupon={coupon.remove}
            submitting={submission.isPending || directCheckout.redirecting}
            blockedReason={view.acceptingSubmissions ? null : view.closedReason}
            errorSlot={
              submission.error ? (
                <Alert variant="destructive">
                  <AlertTitle>Registration not accepted</AlertTitle>
                  <AlertDescription className="whitespace-pre-line">
                    {submission.error.message}
                  </AlertDescription>
                </Alert>
              ) : null
            }
            locked={receipt !== null}
            onSubmit={() => {
              // The registration is created once. Coming back from the payment
              // step and continuing again returns to payment instead of
              // submitting a second registration.
              if (receipt) {
                setStep("Payment");
                if (typeof window !== "undefined") window.scrollTo({ top: 0 });
                return;
              }
              if (submitLock.current.acquire()) submission.mutate();
            }}
          />
        </PublicPhotoUploadProvider>
      </div>
    );
  }

  if (step === "Payment" && (receipt || resumePaymentToken)) {
    // Mobile proof-upload payment renders as a full-screen Apple-style sheet
    // (`.rm-root`, min-height 100dvh). The event page chrome would add padding
    // and a border around it, so the mobile layout is rendered bare — both for
    // a resumed-from-status session and a normal in-flow payment.
    const bareMobile =
      isMobile &&
      paymentContext != null &&
      paymentContext.requirement.required &&
      paymentContext.requirement.requiresProofUpload;
    const body = (
      <>
        {paymentQuery.isLoading ? (
          <Card>
            <CardContent className="text-muted-foreground py-6 text-sm">
              Checking whether a payment is required…
            </CardContent>
          </Card>
        ) : paymentContext ? (
          <PaymentStep
            context={paymentContext}
            registrationToken={registrationToken ?? undefined}
            returnedFromGateway={isReturningFromGateway({
              paymentSearchParam: null,
              paymentStatus: paymentContext.payment?.status ?? null,
            })}
            submitting={paymentMutation.isPending}
            error={paymentError}
            onSubmit={(input) => paymentMutation.mutate(input)}
            onBack={() => {
              if (!receipt && registrationToken) {
                window.location.assign(registrationStatusPath(registrationToken));
                return;
              }
              setStep("Checkout");
              if (typeof window !== "undefined") window.scrollTo({ top: 0 });
            }}
            onSkip={() => {
              if (!receipt && registrationToken) {
                window.location.assign(registrationStatusPath(registrationToken));
                return;
              }
              setStep("Confirmation");
            }}
            detailRows={receipt ? buildReviewRows(fields, answers) : []}
          />
        ) : receipt ? (
          <EventRegistrationConfirmation
            reference={receipt.reference}
            entries={receipt.entries}
            confirmationMessage={receipt.confirmationMessage}
            duplicateNotice={receipt.duplicateNotice}
          />
        ) : null}
      </>
    );
    if (bareMobile) return body;
    return (
      <EventRegistrationShell event={event} organizer={view.form.contact_name} branding={branding}>
        {body}
      </EventRegistrationShell>
    );
  }

  return (
    <EventRegistrationShell event={event} organizer={view.form.contact_name} branding={branding}>
      {step === "Confirmation" && receipt ? (
        <EventRegistrationConfirmation
          reference={receipt.reference}
          entries={receipt.entries}
          confirmationMessage={receipt.confirmationMessage}
          duplicateNotice={receipt.duplicateNotice}
        />
      ) : null}
    </EventRegistrationShell>
  );
}

/** Phase 2 behaviour, kept for events without a combined registration form. */
function TournamentChooserFallback({
  slug,
  failure,
  branding = emptyBranding,
}: {
  slug: string;
  /** Set when the combined form could not be read; shown above the chooser. */
  failure?: EventRegistrationFailure;
  branding?: EventRegistrationBranding;
}) {
  const indexQuery = useQuery(publicEventRegistrationIndexQueryOptions(slug));

  if (indexQuery.isPending) return <LoadingState />;

  if (indexQuery.error || !indexQuery.data) {
    return (
      <UnavailableState failure={failure ?? describeEventRegistrationFailure(indexQuery.error)} />
    );
  }

  const { event, tournaments } = indexQuery.data;

  const pricing = summarizeEventPricing(tournaments);

  return (
    <EventRegistrationShell
      event={event}
      branding={branding}
      summary={(rows) => (
        <EventSummaryCard
          rows={rows}
          price={pricing?.label ?? null}
          priceHint={pricing?.multiple ? "Registration starts from" : null}
          ctaLabel={pricing?.multiple ? "View tournaments" : "Register"}
          onCta={scrollToTournaments}
          ctaDisabled={tournaments.length === 0}
        />
      )}
    >
      <EventMetaRow category="Chess" facts={buildMetaFacts(event, tournaments.length)} />

      {failure ? (
        <Alert variant="destructive">
          <AlertTitle>{failure.title}</AlertTitle>
          <AlertDescription>{failure.description}</AlertDescription>
        </Alert>
      ) : null}

      <EventDescription
        description={event.description}
        longDescription={branding.details.about_long}
      />

      <EventKeyInfo items={buildKeyInfo(null)} />

      <section aria-labelledby="available-tournaments" className="space-y-2.5">
        <h2
          id="available-tournaments"
          className="text-text-primary scroll-mt-24 text-[15px] font-medium sm:text-base"
        >
          Available tournaments
        </h2>

        {tournaments.length === 0 ? (
          <p className="text-text-secondary border-hairline rounded-xl border p-4 text-[13px]">
            No tournament of this event is open for registration right now.
          </p>
        ) : (
          <ul className="desk:grid-cols-2 grid gap-2.5">
            {tournaments.map((row) => (
              <li
                key={row.token}
                className="border-hairline bg-surface-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3.5 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-text-primary truncate text-[15px] font-medium">{row.name}</p>
                  <p className="text-text-secondary text-[13px]">
                    {row.entry_fee > 0
                      ? formatDirectoryAmount(row.entry_fee, row.currency)
                      : "Free entry"}
                  </p>
                  <p className="text-text-success truncate text-xs">
                    {row.capacity ? `${row.capacity} places left` : "Registration open"}
                  </p>
                </div>
                <Button
                  asChild
                  size="sm"
                  className="bg-foreground text-background hover:bg-foreground/90 h-9 shrink-0 rounded-lg px-4 text-[13px] font-medium"
                >
                  <Link
                    to="/register/$token"
                    params={{ token: row.token }}
                    search={{ r: undefined, step: undefined, payment: undefined }}
                  >
                    Register
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <EventGallery images={branding.gallery} eventName={event.name} />
    </EventRegistrationShell>
  );
}
