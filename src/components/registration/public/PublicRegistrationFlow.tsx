// The public registration flow for one registration form (ADR-0027 §7).
//
// State machine: overview → form → review → payment → confirmation; the
// engine owns validation, capacity, duplicates and the payment requirement —
// this component only sequences the steps. Phase 3.1 (ADR-0028 §8): the
// payment step is inserted only after a successful submission, once the
// server has told us a payment is due.
//
// Rendered by both the token link (`/register/{token}`) and the readable
// tournament link (`/t/{slug}/register`), which resolves the same token.

import { useEffect, useMemo, useRef, useState } from "react";
import { createSubmitLock, newSubmissionKey } from "@/lib/registration/submissionGuard";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  canDirectCheckout,
  useDirectGatewayCheckout,
} from "@/components/payment/useDirectGatewayCheckout";
import { AlertCircle, Loader2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmationPanel } from "@/components/registration/public/ConfirmationPanel";
import { GatewayResumeScreen } from "@/components/payment/CompletePaymentScreen";
import { PaymentStep } from "@/components/registration/public/PaymentStep";
import { RegistrationLanding } from "@/components/registration/public/RegistrationLanding";
import { RegistrationCheckoutPage } from "@/components/registration/public/RegistrationCheckoutPage";
import { PublicPhotoUploadProvider } from "@/components/registration/RegistrationPhotoField";
import { buildTournamentLandingTarget } from "@/lib/registration/publicLandingTarget";
import { registrationStatusPath } from "@/lib/registration/public-link";
import { useIsMobile } from "@/hooks/use-mobile";
import { SubmittedDetailsCard } from "@/components/registration/public/SubmittedDetailsCard";
import { withMandatoryEmail } from "@/lib/registration/mandatoryEmail";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import { useRegistrationAnswers } from "@/components/registration/useRegistrationAnswers";
import { resolvePublicRegistrationOutcome } from "@/lib/registration/publicOutcome";
import { buildReviewRows } from "@/lib/registration/submission";
import { publicEventRegistrationFormQueryOptions } from "@/services/registration/publicEventRegistration.queries";
import { PublicEventRegistrationPage } from "@/routes/register.event.$slug";
import { hasSubmittedProof } from "@/lib/payment/proofState";
import { rememberRegistrationInUrl } from "@/lib/registration/registrationUrl";
import {
  clearRegistrationResume,
  loadRegistrationResume,
  saveRegistrationResume,
  type ResumableStep,
} from "@/lib/registration/resume";
import type { RegistrationAvailabilityState } from "@/lib/registration/availability";
import type { RegistrationAnswers } from "@/lib/registration/validation";
import { emptyBranding } from "@/lib/events/registration-branding";
import {
  derivePublicRegistrationSummary,
  formatPaymentAmount,
  isReturningFromGateway,
  needsPaymentReupload,
} from "@/lib/payment";
import { submitPublicPaymentProof } from "@/services/payment/publicPayment.functions";
import { publicPaymentQueryOptions } from "@/services/payment/publicPayment.queries";
import type { PublicPaymentReceipt } from "@/services/payment/payment.types";
import {
  checkSelectionCount,
  resolveSubmissionTournamentIds,
  toggleSelection,
} from "@/lib/registration/tournamentSelection";
import { submitPublicEventRegistration } from "@/services/registration/publicEventRegistration.functions";
import { publicEventContextForFormQueryOptions } from "@/services/registration/publicEventRegistration.queries";
import { submitPublicRegistration } from "@/services/registration/publicRegistration.functions";
import { publicRegistrationQueryOptions } from "@/services/registration/publicRegistration.queries";
import { publicFormBrandingQueryOptions } from "@/services/registration/publicFormBranding.queries";
import { publicRegistrationFeeQueryOptions } from "@/services/registration/publicRegistrationFee.queries";
import { publicRegistrationStatusQueryOptions } from "@/services/registration/publicStatus.queries";
import { useRegistrationCoupon } from "@/components/registration/public/useRegistrationCoupon";
import type { PublicRegistrationReceipt } from "@/services/registration/publicRegistration.types";

export interface PublicRegistrationSearch {
  r?: string;
  step?: "payment";
  new?: "1";
  payment?: "cashfree";
}

/** Shared search contract for every public registration route. */
export function validateRegistrationSearch(
  search: Record<string, unknown>,
): PublicRegistrationSearch {
  const out: PublicRegistrationSearch = {};
  // `r` carries a registration token so an organizer's "upload a new
  // screenshot" link opens this form at the payment step on any device.
  if (typeof search["r"] === "string" && search["r"] !== "") out.r = search["r"];
  if (search["step"] === "payment") out.step = "payment";
  if (search["new"] === "1" || search["new"] === 1) out.new = "1";
  // Phase 6.3 P0 #2 — the gateway return marker. A hint only: the payment
  // itself is still verified server-side.
  if (search["payment"] === "cashfree") out.payment = "cashfree";
  return out;
}

function Shell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="public-ui bg-background text-foreground min-h-screen">
      <main className={`mx-auto w-full px-4 py-6 sm:py-8 ${wide ? "max-w-[1040px]" : "max-w-2xl"}`}>
        <div className="space-y-5">{children}</div>
      </main>
    </div>
  );
}

/**
 * Resolves the slug against the published EVENT registration form. The event
 * form record — not the URL — decides what the page represents.
 */
function EventSlugFallback({ slug, newPlayer = false }: { slug: string; newPlayer?: boolean }) {
  const eventForm = useQuery({
    ...publicEventRegistrationFormQueryOptions(slug),
    retry: false,
  });
  if (eventForm.isPending) {
    return (
      <Shell>
        <Card>
          <CardContent className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Opening registration…
          </CardContent>
        </Card>
      </Shell>
    );
  }
  if (eventForm.isError || !eventForm.data) return <RegistrationUnavailable />;
  return <PublicEventRegistrationPage slug={slug} newPlayer={newPlayer} />;
}

export function RegistrationUnavailable() {
  return (
    <Shell>
      <Alert variant="destructive">
        <AlertCircle aria-hidden="true" className="size-4" />
        <AlertTitle>Registration link unavailable</AlertTitle>
        <AlertDescription>
          This registration link is invalid, has been withdrawn, or is not published yet. Please
          check the link with the tournament organizer.
        </AlertDescription>
      </Alert>
      <Button asChild variant="outline">
        <Link to="/">Back to home</Link>
      </Button>
    </Shell>
  );
}

/** Titles for the non-open availability states (never "closed" for a full form). */
const CLOSED_STATE_TITLES: Partial<Record<RegistrationAvailabilityState, string>> = {
  full: "Registration is full",
  not_open_yet: "Registration has not opened yet",
  closed: "Registration is closed",
  unavailable: "Registration is unavailable",
};

/** The public landing page, then the existing two-step flow and confirmation. */
type RegistrationStep = "Landing" | "Details" | "Payment" | "Confirmation";

export interface PublicRegistrationFlowProps {
  token: string;
  search: PublicRegistrationSearch;
  /** Drops `r`, `step` and `new` from the current URL (route-typed navigate). */
  clearSearch: () => void;
  /** Token links may also be event slugs; readable links never are. */
  eventSlugFallback?: boolean;
}

export function PublicRegistrationFlow({
  token,
  search,
  clearSearch,
  eventSlugFallback = true,
}: PublicRegistrationFlowProps) {
  const navigate = useNavigate();
  const query = useQuery(publicRegistrationQueryOptions(token));
  const view = query.data ?? null;
  const fields = useMemo(
    () => (view ? normalizeFields(withMandatoryEmail(view.fields)) : []),
    [view],
  );
  const { answers, setAnswers, handleChange } = useRegistrationAnswers(fields);

  const [step, setStep] = useState<RegistrationStep>(search.new === "1" ? "Details" : "Landing");
  const [honeypot, setHoneypot] = useState("");
  const [receipt, setReceipt] = useState<PublicRegistrationReceipt | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [paymentReceipt, setPaymentReceipt] = useState<PublicPaymentReceipt | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [resumed, setResumed] = useState(false);
  // Event forms only: which tournament(s) of the event the participant enters.
  const [selectedTournamentIds, setSelectedTournamentIds] = useState<string[]>([]);
  const hydrated = useRef(false);
  // Double-submit guard: a synchronous latch plus one key per logical attempt,
  // so a double-click or a retried request returns the same registration.
  const submitLock = useRef(createSubmitLock());
  const submissionKey = useRef<string | null>(null);
  const isMobile = useIsMobile();

  // Resume after a refresh: the registration already exists, so the flow must
  // pick up where it stopped instead of inviting a duplicate submission.
  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    if (search.new === "1") {
      clearRegistrationResume(token);
      setStep("Details");
      clearSearch();
      return;
    }
    const snapshot = loadRegistrationResume(token);
    if (!snapshot) return;
    setReceipt(snapshot.receipt);
    setPaymentReceipt(snapshot.paymentReceipt);
    setAnswers((current) => ({ ...current, ...snapshot.answers }));
    setStep(snapshot.step);
    setResumed(true);
  }, [token, search.new, clearSearch, setAnswers]);

  function persist(
    next: ResumableStep,
    nextReceipt: PublicRegistrationReceipt,
    nextPayment: PublicPaymentReceipt | null,
    nextAnswers: RegistrationAnswers,
  ) {
    saveRegistrationResume(token, {
      receipt: nextReceipt,
      paymentReceipt: nextPayment,
      step: next,
      answers: nextAnswers,
    });
  }

  // A deep link (`?r=<registration token>&step=payment`) resumes the payment
  // step even on a device that never held the localStorage snapshot.
  const linkedToken = search.new === "1" ? null : (search.r ?? null);
  const registrationToken = receipt?.registrationToken ?? linkedToken;
  // Opened from /status/:id (or the organizer's re-upload link): Back, Skip and
  // a successful submission all return to that same status page.
  const paymentResumeToken = search.step === "payment" ? linkedToken : null;
  const paymentQuery = useQuery(
    // Poll while the registrant waits, so a re-upload request lands without a
    // manual refresh.
    publicPaymentQueryOptions(registrationToken, { refetchInterval: 15_000 }),
  );
  const paymentContext = paymentQuery.data ?? null;
  const paymentDue = paymentContext?.requirement.required === true;
  // A decided payment (approved or rejected) can no longer accept proof.
  const paymentDecided =
    paymentContext?.payment?.status === "rejected" ||
    paymentContext?.payment?.status === "approved";

  // Phase 6.5 P2 #1 — entering the payment step revalidates the public payment
  // context immediately, so an organizer's payment-method change is reflected
  // without waiting for the poll interval. Server validation is unchanged.
  const paymentRefetch = paymentQuery.refetch;
  useEffect(() => {
    if (step !== "Payment" || !registrationToken) return;
    void paymentRefetch();
  }, [step, registrationToken, paymentRefetch]);

  // "Needs re-upload": the payment is back to `submitted` with no proof, at the
  // organizer's request. The registration itself stays active.
  const reuploadRequested =
    paymentContext?.payment != null &&
    needsPaymentReupload(paymentContext.payment.status, {
      reuploadRequestedAt: paymentContext.payment.reuploadRequestedAt,
      hasScreenshot: paymentContext.payment.hasScreenshot,
    });

  // Hydrate the flow from the link when there is no local snapshot.
  useEffect(() => {
    if (receipt || !linkedToken || !paymentContext) return;
    // Proof already in (or nothing owed): show the existing registration's
    // status, never a fresh form or a second upload.
    if (hasSubmittedProof(paymentContext.payment) || !paymentContext.requirement.required) {
      window.location.replace(registrationStatusPath(linkedToken));
      return;
    }
    setReceipt({
      reference: paymentContext.registration.reference,
      registrationToken: linkedToken,
      status: paymentContext.registration.status,
      waitlistPosition: null,
      duplicateNotice: null,
      confirmationMessage: null,
    });
    setStep("Payment");
  }, [receipt, linkedToken, paymentContext]);

  // Confirmation → Payment the moment a re-upload is requested.
  useEffect(() => {
    if (!reuploadRequested || !receipt || step !== "Confirmation") return;
    setPaymentReceipt(null);
    setStep("Payment");
    persist("Payment", receipt, null, answers);
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reuploadRequested, receipt, step]);

  // Phase 4.3 — once the organizer decides, the registrant should land on the
  // status page without clicking anything. We poll the existing public status
  // service (the single source of truth) only while an existing registration is
  // in play, then navigate. Confirmed and rejected both leave this route.
  const statusQuery = useQuery(
    publicRegistrationStatusQueryOptions(registrationToken, {
      refetchInterval: 12_000,
    }),
  );
  const publicStatus = statusQuery.data ?? null;
  // The shared domain derivation, fed only with authoritative server state.
  const outcome = publicStatus
    ? resolvePublicRegistrationOutcome({
        registrationStatus: publicStatus.status,
        paymentStatus: publicStatus.paymentStatus ?? paymentContext?.payment?.status ?? null,
        paymentMethod: publicStatus.paymentMethod,
        confirmationState: publicStatus.confirmation.state,
        registrationNumber: publicStatus.registrationNumber,
      })
    : "pending";
  const confirmed = outcome === "confirmed";
  const rejected = outcome === "rejected";
  const leaving = confirmed || rejected;
  const redirected = useRef(false);

  useEffect(() => {
    if (!leaving || !registrationToken || redirected.current) return;
    redirected.current = true;
    // One-shot, `replace`: /status/$token never links back here, so no loop.
    void navigate({
      to: "/status/$token",
      params: { token: registrationToken },
      // Remember the registration page so the confirmation screen can offer
      // "Register another player" without guessing a route.
      search: { from: window.location.pathname },
      replace: true,
    });
  }, [leaving, registrationToken, navigate]);

  const reviewRows = useMemo(() => buildReviewRows(fields, answers), [fields, answers]);

  // The resume snapshot in localStorage is a hint about *where the registrant
  // got to*, never the truth about money. Whenever the public payment context
  // has answered, the displayed registration and payment status come from it,
  // so an organizer decision (approve / reject / re-upload requested) shows up
  // on a plain reload.
  const summary = useMemo(
    () =>
      derivePublicRegistrationSummary({
        live: paymentContext
          ? {
              reference: paymentContext.registration.reference,
              registrationStatus: paymentContext.registration.status,
              method: paymentContext.requirement.method ?? null,
              formattedAmount: paymentContext.payment
                ? formatPaymentAmount(
                    paymentContext.payment.amount,
                    paymentContext.payment.currency,
                  )
                : paymentContext.requirement.formattedAmount,
              payment: paymentContext.payment,
            }
          : null,
        snapshot: paymentReceipt
          ? {
              reference: paymentReceipt.reference,
              paymentStatus: paymentReceipt.paymentStatus,
              formattedAmount: paymentReceipt.formattedAmount,
              utr: paymentReceipt.utr,
            }
          : null,
        snapshotRegistrationStatus: receipt?.status ?? "pending",
      }),
    [paymentContext, paymentReceipt, receipt],
  );

  // Standalone tournament forms resolve to null here, so their flow is
  // untouched. Event forms get the organizer-enabled tournaments plus the
  // configured selection rule (single / multiple, min, max).
  const brandingQuery = useQuery(publicFormBrandingQueryOptions(token));
  // The amount that is actually charged, resolved from the same settings the
  // payment step uses. The form's free-text `entry_fee` label is display only
  // and must never decide whether the summary says "Free".
  const feeQuery = useQuery(publicRegistrationFeeQueryOptions(token));
  const eventContextQuery = useQuery(publicEventContextForFormQueryOptions(token));
  const eventContext = eventContextQuery.data ?? null;
  const tournamentOptions = eventContext?.tournaments ?? [];
  const selectionConfig = eventContext?.selection ?? null;
  const submissionTournamentIds = resolveSubmissionTournamentIds(
    tournamentOptions,
    selectedTournamentIds,
    selectionConfig?.mode !== "single",
  );
  const coupon = useRegistrationCoupon(token);
  // One eligible tournament is implicit except in exact-one mode, which still
  // requires the participant to make an explicit choice.
  const showTournamentSelector = tournamentOptions.length > 1 || selectionConfig?.mode === "single";

  useEffect(() => {
    if (!eventContext || receipt) return;
    setSelectedTournamentIds((current) => {
      const valid = current.filter((id) =>
        tournamentOptions.some((option) => option.tournament_id === id),
      );
      if (valid.length > 0) return valid.length === current.length ? current : valid;
      if (
        selectionConfig?.mode !== "single" &&
        tournamentOptions.length === 1 &&
        tournamentOptions[0]
      ) {
        return [tournamentOptions[0].tournament_id];
      }
      return valid.length === current.length ? current : valid;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventContext, receipt]);

  // An event with no tournaments yet has nothing to pick: collect details only
  // and leave the count rules to events that actually have tournaments.
  const hasSelectableTournaments = tournamentOptions.length > 0;
  const selectionCheck =
    selectionConfig !== null && hasSelectableTournaments
      ? checkSelectionCount(selectionConfig, submissionTournamentIds.length)
      : { ok: true, message: null };
  const selectionBlocked =
    eventContext !== null && !selectionCheck.ok
      ? (selectionCheck.message ?? "Select a tournament to continue.")
      : null;

  const queryClient = useQueryClient();
  const directCheckout = useDirectGatewayCheckout();

  const mutation = useMutation({
    mutationFn: async () => {
      submissionKey.current ??= newSubmissionKey();
      const key = submissionKey.current;
      // Event-level form: one submission, fanned out server-side into one
      // ordinary tournament registration per selected tournament.
      if (eventContext && eventContext.slug !== null) {
        const eventReceipt = await submitPublicEventRegistration({
          data: {
            slug: eventContext.slug,
            tournamentIds: submissionTournamentIds,
            answers,
            website: honeypot,
            submissionKey: key,
          },
        });
        return {
          reference: eventReceipt.reference,
          registrationToken: eventReceipt.registrationToken,
          status: eventReceipt.status,
          waitlistPosition: null,
          duplicateNotice: eventReceipt.duplicateNotice,
          confirmationMessage: eventReceipt.confirmationMessage,
        } satisfies PublicRegistrationReceipt;
      }
      return submitPublicRegistration({
        data: { token, answers, website: honeypot, submissionKey: key },
      });
    },
    onSuccess: (result) => {
      // Done: the next logical registration (e.g. another player) gets a new key.
      submissionKey.current = null;
      setReceipt(result);
      setSubmitError(null);
      rememberRegistrationInUrl(result.registrationToken);
      // The payment context is fetched with the new token; the payment step
      // decides for itself whether anything is owed.
      persist("Payment", result, null, answers);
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
    onSettled: () => submitLock.current.release(),
    onError: (error: Error) => {
      setSubmitError(error.message || "We could not submit your registration. Please try again.");
    },
  });

  const paymentMutation = useMutation({
    mutationFn: (input: { screenshotPath: string; utr: string | null; notes: string | null }) =>
      submitPublicPaymentProof({ data: { registrationToken: registrationToken!, ...input } }),
    onSuccess: (result) => {
      setPaymentReceipt(result);
      setPaymentError(null);
      goTo("Confirmation");
      if (receipt) persist("Confirmation", receipt, result, answers);
    },
    onError: (error: Error) => {
      setPaymentError(error.message || "We could not record your payment. Please try again.");
    },
  });

  function goTo(next: RegistrationStep) {
    setStep(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }

  if (query.isLoading) {
    return (
      <Shell>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-48 w-full" />
        </div>
      </Shell>
    );
  }

  // A decided registration (confirmed or rejected) never sees this flow again.
  if (leaving) {
    return (
      <Shell>
        <Card>
          <CardContent className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            {confirmed
              ? "Your registration is confirmed — taking you to your status page…"
              : "Taking you to your registration status page…"}
          </CardContent>
        </Card>
      </Shell>
    );
  }

  // The public path is one canonical /register/{slug}. A slug that is not a
  // registration-form token may still be an EVENT registration slug, so the
  // event flow gets a chance to resolve it before we call the link invalid.
  if (query.isError || !view)
    return eventSlugFallback ? (
      <EventSlugFallback slug={token} newPlayer={search.new === "1"} />
    ) : (
      <RegistrationUnavailable />
    );

  const tournamentName = view.tournament?.name ?? view.event?.name ?? view.form.name;

  // The public landing page owns the full viewport, so it renders outside the
  // registration Shell. Everything after "Register Now" is unchanged.
  if (step === "Landing") {
    return (
      <RegistrationLanding
        view={view}
        branding={brandingQuery.data ?? emptyBranding}
        onRegister={() => goTo("Details")}
      />
    );
  }

  // One-page checkout: player details, (event) tournament selection and the
  // registration summary. Submission and payment are the existing flow.
  if (step === "Details") {
    const landing = buildTournamentLandingTarget({
      view,
      branding: brandingQuery.data ?? emptyBranding,
    });
    // Authoritative fee first; the form's label is only a fallback for forms
    // that have no payment settings at all.
    const resolvedFee = feeQuery.data ?? null;
    const parsedLabelFee = view.form.entry_fee
      ? Number(view.form.entry_fee.replace(/[^0-9.]/g, ""))
      : 0;
    const parsedFee = resolvedFee
      ? resolvedFee.amount
      : Number.isFinite(parsedLabelFee)
        ? parsedLabelFee
        : 0;
    return (
      <div className="public-ui">
        <PublicPhotoUploadProvider formId={view.form.id}>
          <RegistrationCheckoutPage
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
              showTournamentSelector && selectionConfig
                ? {
                    config: selectionConfig,
                    tournaments: tournamentOptions,
                    selectedIds: submissionTournamentIds,
                    onToggle: (tournamentId: string) =>
                      setSelectedTournamentIds((current) =>
                        toggleSelection(selectionConfig, current, tournamentId),
                      ),
                    countMessage: selectionBlocked,
                    countOk: selectionBlocked === null,
                  }
                : null
            }
            entryFee={Number.isFinite(parsedFee) ? parsedFee : 0}
            currency={resolvedFee?.currency ?? "INR"}
            entryLabel={resolvedFee ? null : view.form.entry_fee}
            eventFee={eventContext?.fee ?? null}
            pricingPending={eventContextQuery.isPending || feeQuery.isPending}
            terms={brandingQuery.data?.details.terms?.trim() || view.form.rules}
            couponEnabled={
              Boolean(eventContext?.fee ?? feeQuery.data) &&
              (eventContext?.couponEnabled === true || feeQuery.data?.couponEnabled === true)
            }
            couponApplication={coupon.application}
            couponError={coupon.error}
            couponPending={coupon.pending}
            onApplyCoupon={coupon.apply}
            onRemoveCoupon={coupon.remove}
            submitting={mutation.isPending || directCheckout.redirecting}
            locked={receipt !== null}
            blockedReason={
              view.acceptingSubmissions
                ? null
                : (view.closedReason ??
                  CLOSED_STATE_TITLES[view.availability.state] ??
                  "Registration is closed.")
            }
            errorSlot={
              submitError ? (
                <Alert variant="destructive">
                  <AlertCircle aria-hidden="true" className="size-4" />
                  <AlertTitle>Submission failed</AlertTitle>
                  <AlertDescription className="whitespace-pre-wrap">{submitError}</AlertDescription>
                </Alert>
              ) : null
            }
            onSubmit={() => {
              // The registration is created once; returning here never duplicates.
              if (receipt) {
                goTo("Payment");
                return;
              }
              if (view.acceptingSubmissions && submitLock.current.acquire()) mutation.mutate();
            }}
          />
        </PublicPhotoUploadProvider>
      </div>
    );
  }

  // Mobile proof-upload payment renders as a full-screen Apple-style sheet
  // (`.rm-root`, min-height 100dvh). The Shell wrapper would add `px-4 py-6`
  // padding and a dark border around it, so the mobile layout is rendered bare
  // — the same way the status page renders its mobile screens.
  const mobilePaymentActive =
    isMobile &&
    step === "Payment" &&
    receipt != null &&
    paymentContext != null &&
    !paymentDecided &&
    paymentContext.requirement.required &&
    paymentContext.requirement.requiresProofUpload;

  if (mobilePaymentActive && receipt && paymentContext) {
    return (
      <PaymentStep
        context={paymentContext}
        registrationToken={registrationToken ?? undefined}
        returnedFromGateway={isReturningFromGateway({
          paymentSearchParam: search.payment ?? null,
          paymentStatus: paymentContext.payment?.status ?? null,
        })}
        submitting={paymentMutation.isPending}
        error={paymentError}
        onSubmit={(input) => paymentMutation.mutate(input)}
        onBack={() => goTo("Details")}
        detailsSlot={<SubmittedDetailsCard rows={reviewRows} reference={receipt.reference} />}
        detailRows={reviewRows}
        onSkip={() => {
          goTo("Confirmation");
          persist("Confirmation", receipt, paymentReceipt, answers);
        }}
      />
    );
  }

  // Started PayU checkout but came back / dropped off: the full-page
  // "Complete your payment" screen (shared with the status page).
  if (
    step === "Payment" &&
    receipt &&
    paymentContext &&
    registrationToken &&
    !paymentDecided &&
    paymentContext.gateway.provider === "payu" &&
    paymentContext.requirement.method === "gateway" &&
    paymentContext.payment?.status !== "approved" &&
    (paymentContext.payment?.status === "rejected" ||
      isReturningFromGateway({
        paymentSearchParam: search.payment ?? null,
        paymentStatus: paymentContext.payment?.status ?? null,
      }))
  ) {
    return (
      <GatewayResumeScreen
        context={paymentContext}
        registrationToken={registrationToken}
        rows={reviewRows}
        onBack={() => goTo("Details")}
        extra={{
          organizerContact: {
            name: brandingQuery.data?.host.name || null,
            phone: brandingQuery.data?.host.phone || null,
            email: brandingQuery.data?.host.email || view.form.contact_email || null,
          },
        }}
      />
    );
  }

  return (
    <Shell wide={step === "Payment"}>
      {resumed && receipt ? (
        <Alert>
          <AlertCircle aria-hidden="true" className="size-4" />
          <AlertTitle>We found your registration</AlertTitle>
          <AlertDescription>
            Your registration (reference {receipt.reference}) was already submitted, so we picked up
            where you left off. There is no need to register again.
          </AlertDescription>
        </Alert>
      ) : null}

      {!view.acceptingSubmissions && step !== "Confirmation" ? (
        <Alert>
          <AlertCircle aria-hidden="true" className="size-4" />
          <AlertTitle>
            {CLOSED_STATE_TITLES[view.availability.state] ?? "Registration is closed"}
          </AlertTitle>
          <AlertDescription>{view.closedReason}</AlertDescription>
        </Alert>
      ) : null}

      {step === "Payment" && receipt ? (
        paymentQuery.isLoading ? (
          <Card>
            <CardContent className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Checking whether a payment is required…
            </CardContent>
          </Card>
        ) : paymentDecided ? (
          // The organizer has already decided this payment. The server refuses
          // a new screenshot until they explicitly request a re-upload (which
          // returns the payment to `submitted`), so the upload form is hidden
          // and the persisted decision is shown instead.
          <ConfirmationPanel
            receipt={receipt}
            tournamentName={tournamentName}
            summary={summary}
            details={reviewRows}
          />
        ) : paymentContext ? (
          <div>
            <PaymentStep
              context={paymentContext}
              registrationToken={registrationToken ?? undefined}
              returnedFromGateway={isReturningFromGateway({
                paymentSearchParam: search.payment ?? null,
                paymentStatus: paymentContext.payment?.status ?? null,
              })}
              submitting={paymentMutation.isPending}
              error={paymentError}
              onSubmit={(input) => paymentMutation.mutate(input)}
              onBack={() => goTo("Details")}
              detailsSlot={<SubmittedDetailsCard rows={reviewRows} reference={receipt.reference} />}
              detailRows={reviewRows}
              onSkip={() => {
                goTo("Confirmation");
                persist("Confirmation", receipt, paymentReceipt, answers);
              }}
            />
          </div>
        ) : (
          <ConfirmationPanel
            receipt={receipt}
            tournamentName={tournamentName}
            summary={summary}
            details={reviewRows}
          />
        )
      ) : null}

      {step === "Confirmation" && receipt ? (
        <ConfirmationPanel
          receipt={receipt}
          tournamentName={tournamentName}
          summary={summary}
          details={reviewRows}
        />
      ) : null}
    </Shell>
  );
}
