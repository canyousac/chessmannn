// "Complete your payment" — the screen a registrant sees when they started
// hosted checkout (PayU) but came back or dropped off before paying, or when a
// manual (QR / bank transfer) payment is due or its proof is under review.
//
// Presentation only, shared by /register/:token and /status/:token so both
// look identical until they are merged into one page. Each page supplies the
// facts it already has and an `onPay` that re-uses the existing checkout
// handoff; settlement and verification stay server-side.

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Check,
  ChevronLeft,
  Copy,
  Hourglass,
  Loader2,
  Lock,
  RefreshCw,
  Trophy,
} from "lucide-react";

import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { PublicAppearanceMenuButton } from "@/components/public/PublicAppearanceControls";
import { Button } from "@/components/ui/button";
import {
  OrganizerContact,
  hasOrganizerContact,
  type OrganizerContactInfo,
} from "@/components/registration/public/OrganizerContact";
import { WhatsappLogo } from "@/components/registration/public/WhatsappLogo";
import { useDirectGatewayCheckout } from "@/components/payment/useDirectGatewayCheckout";
import {
  completePaymentCopy,
  completePaymentHeader,
  participantFromRows,
  type CompletePaymentStage,
  type RowLike,
} from "@/lib/payment/completePaymentScreen";
import { sanitizeWhatsappUrl } from "@/lib/events/event-details";
import { ParticipantDetails } from "@/components/payment/ParticipantDetails";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

export interface CompletePaymentScreenProps {
  organizationName: string | null;
  reference: string;
  tournamentName: string | null;
  tournamentSubtitle?: string | null;
  dateLabel?: string | null;
  venueLabel?: string | null;
  participantName: string | null;
  participantContact?: string | null;
  formattedAmount: string;
  currency: string;
  submittedAt?: string | null;
  testMode?: boolean;
  paying: boolean;
  error?: string | null;
  onPay?: () => void;
  onBack?: () => void;
  organizerContact?: OrganizerContactInfo | null;
  /** Registration token: enables the expandable, editable participant details. */
  detailsToken?: string | null;
  /** How the payment is made: PayU hosted checkout or a manual QR/transfer. */
  payKind?: "payu" | "manual";
  /** `pay` = payment still due; `review` = organizer action is outstanding. */
  stage?: CompletePaymentStage;
  /** Distinguishes payment proof review from general registration approval. */
  reviewKind?: "payment" | "registration";
  /** When the payment proof was sent (review stage). */
  proofSubmittedAt?: string | null;
  /** Re-reads the authoritative status (review stage). */
  onRefresh?: () => Promise<unknown> | void;
  /** Organizer's saved community link; shown only when valid. */
  communityWhatsappUrl?: string | null;
}

function initials(name: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() ||
    "?"
  );
}

function whenParts(iso: string | null | undefined): { day: string; time: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return {
    day: d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
    time: d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
  };
}

export function CompletePaymentScreen(props: CompletePaymentScreenProps) {
  const {
    organizationName,
    reference,
    tournamentName,
    tournamentSubtitle,
    dateLabel,
    venueLabel,
    participantName,
    participantContact,
    formattedAmount,
    currency,
    submittedAt,
    testMode,
    paying,
    error,
    onPay,
    onBack,
    organizerContact,
    detailsToken,
    payKind = "payu",
    stage = "pay",
    reviewKind = "payment",
    proofSubmittedAt,
    onRefresh,
    communityWhatsappUrl,
  } = props;
  const copy = completePaymentCopy(payKind);
  const header = completePaymentHeader(stage, reviewKind);
  const reviewing = stage === "review";
  const reviewingRegistration = reviewing && reviewKind === "registration";
  const [toast, setToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(reference);
    } catch {
      /* clipboard may be blocked; still confirm */
    }
    setToast(`Reference ${reference} copied`);
  }

  async function refresh() {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
      setToast("Status updated");
    } finally {
      setRefreshing(false);
    }
  }

  const submitted = whenParts(submittedAt);
  const proofSent = whenParts(proofSubmittedAt);
  const hasSchedule = Boolean(dateLabel || venueLabel);
  const organizerLabel = organizerContact?.name || organizationName || "the organizer";
  const whatsappHref = sanitizeWhatsappUrl(communityWhatsappUrl);

  return (
    <div className="public-ui cpay">
      <div className="shell">
        <header className="cpay-nav">
          <div className="flex min-w-0 items-center gap-2">
            <ChessManagerLogo className="hidden h-8 w-auto min-w-0 shrink md:block" />
          </div>
          <PublicAppearanceMenuButton />
        </header>
        {onBack ? (
          <div className="bar">
            <Button type="button" variant="ghost" className="btn" onClick={onBack}>
              <ChevronLeft className="i" style={{ width: 18, height: 18 }} aria-hidden="true" />
              Back
            </Button>
          </div>
        ) : null}

        <header className="hd">
          <div>
            {organizationName ? <p className="eyebrow">{organizationName}</p> : null}
            <div className="ttl">
              <h1>{header.title}</h1>
              <span className={`tag${reviewing ? " rv" : ""}`}>{header.tag}</span>
            </div>
          </div>
          <span className="ref">
            Reference <b className="mono">{reference}</b>
            <button
              type="button"
              className="cp"
              aria-label={`Copy reference ${reference}`}
              onClick={copyReference}
            >
              <Copy className="i" aria-hidden="true" />
            </button>
          </span>
        </header>
        <p className="found">{header.found}</p>

        <div className="bn">
          <div className="stk">
            <section className="card" aria-labelledby="cpay-rg">
              <div className="chd">
                <h2 className="ct" id="cpay-rg">
                  Your
                  <br />
                  registration
                </h2>
              </div>
              <div className={`pn2${hasSchedule ? "" : " one"}`}>
                <div>
                  <div className="r">
                    <span className="ico">
                      <Trophy className="i" aria-hidden="true" />
                    </span>
                    Tournament
                  </div>
                  <b>{tournamentName ?? "Tournament"}</b>
                  {tournamentSubtitle ? <small>{tournamentSubtitle}</small> : null}
                </div>
                {hasSchedule ? (
                  <div>
                    <div className="r">
                      <span className="ico">
                        <Calendar className="i" aria-hidden="true" />
                      </span>
                      Date and venue
                    </div>
                    {dateLabel ? <b>{dateLabel}</b> : null}
                    {venueLabel ? <small>{venueLabel}</small> : null}
                  </div>
                ) : null}
              </div>
              {detailsToken ? (
                <ParticipantDetails
                  token={detailsToken}
                  fallbackName={participantName}
                  fallbackContact={participantContact ?? null}
                />
              ) : participantName ? (
                <div className="who">
                  <p className="l">Participant</p>
                  <span className="av" aria-hidden="true">
                    {initials(participantName)}
                  </span>
                  <div className="t">
                    <b>{participantName}</b>
                    {participantContact ? <small>{participantContact}</small> : null}
                  </div>
                </div>
              ) : null}
            </section>

            <section className="card" aria-labelledby="cpay-tl">
              <h2 className="ct s" id="cpay-tl">
                Timeline
              </h2>
              <ol className="tl">
                <li className="d">
                  <div className="when">
                    <b>{submitted?.day ?? "Done"}</b>
                    {submitted?.time ?? ""}
                  </div>
                  <span className="nd" aria-hidden="true">
                    <Check className="i" strokeWidth={2.8} />
                  </span>
                  <div className="ev">
                    <b>
                      <span className="sr">Completed: </span>Registration submitted
                    </b>
                    <p>We have your details.</p>
                  </div>
                </li>
                {reviewingRegistration ? (
                  <li className="c" aria-current="step">
                    <div className="when">
                      <b>Now</b>
                    </div>
                    <span className="nd" aria-hidden="true" />
                    <div className="ev">
                      <b>
                        <span className="sr">Current step: </span>Organizer approval
                      </b>
                      <p>{organizerLabel} is reviewing your registration. No action is needed.</p>
                    </div>
                  </li>
                ) : reviewing ? (
                  <>
                    <li className="d">
                      <div className="when">
                        <b>{proofSent?.day ?? "Done"}</b>
                        {proofSent?.time ?? ""}
                      </div>
                      <span className="nd" aria-hidden="true">
                        <Check className="i" strokeWidth={2.8} />
                      </span>
                      <div className="ev">
                        <b>
                          <span className="sr">Completed: </span>Payment proof sent
                        </b>
                        <p>We received your proof for {formattedAmount}.</p>
                      </div>
                    </li>
                    <li className="c" aria-current="step">
                      <div className="when">
                        <b>Now</b>
                      </div>
                      <span className="nd" aria-hidden="true" />
                      <div className="ev">
                        <b>
                          <span className="sr">Current step: </span>Payment verification
                        </b>
                        <p>{organizerLabel} is checking your payment. No action is needed.</p>
                      </div>
                    </li>
                  </>
                ) : (
                  <li className="c" aria-current="step">
                    <div className="when">
                      <b>Now</b>
                    </div>
                    <span className="nd" aria-hidden="true" />
                    <div className="ev">
                      <b>
                        <span className="sr">Current step: </span>Payment
                      </b>
                      <p>{formattedAmount} due now. Complete your payment to confirm your place.</p>
                    </div>
                  </li>
                )}
                <li className="u">
                  <div className="when">
                    <b>Next</b>
                  </div>
                  <span className="nd" aria-hidden="true" />
                  <div className="ev">
                    <b>
                      <span className="sr">Upcoming: </span>Registration confirmed
                    </b>
                    <p>Your registration number is issued once the event roster is finalized.</p>
                  </div>
                </li>
              </ol>
            </section>
          </div>

          <section className="card pay" aria-labelledby="cpay-pt">
            <h2 className="lb" id="cpay-pt">
              {reviewingRegistration ? "Registration status" : "Entry fee"}
            </h2>
            <div className="big">
              <b>{reviewingRegistration ? "Under review" : formattedAmount}</b>
              {reviewingRegistration ? null : <span>{currency}</span>}
            </div>
            {participantName || tournamentName ? (
              <p className="for">
                {participantName ? (
                  <>
                    For <b>{participantName}</b>
                  </>
                ) : null}
                {participantName && tournamentName ? " · " : null}
                {tournamentName}
              </p>
            ) : null}
            {error ? (
              <p className="err" role="alert">
                <AlertCircle
                  className="i"
                  aria-hidden="true"
                  style={{
                    width: 16,
                    height: 16,
                    display: "inline",
                    verticalAlign: "-3px",
                    marginRight: 6,
                  }}
                />
                {error}
              </p>
            ) : null}
            {reviewing ? (
              <>
                <div className="rvs" role="status">
                  <span className="rvi" aria-hidden="true">
                    <Hourglass className="i" />
                  </span>
                  <div>
                    <b>{reviewingRegistration ? "Registration under review" : "Proof received"}</b>
                    <p>
                      {reviewingRegistration
                        ? `Waiting for ${organizerLabel} to approve your registration.`
                        : `Waiting for ${organizerLabel} to verify your payment.`}
                    </p>
                  </div>
                </div>
                {onRefresh ? (
                  <button type="button" className="go sec" onClick={refresh} disabled={refreshing}>
                    {refreshing ? (
                      <Loader2 className="i animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="i" aria-hidden="true" />
                    )}
                    <span>{refreshing ? "Checking…" : "Check status"}</span>
                  </button>
                ) : null}
                <p className="sm">
                  {reviewingRegistration
                    ? "Keep this link to check your registration status."
                    : "This page updates once your payment is verified. Keep this link to check your status."}
                </p>
              </>
            ) : (
              <>
                <button type="button" className="go" onClick={onPay} disabled={paying}>
                  {paying ? (
                    <Loader2 className="i animate-spin" aria-hidden="true" />
                  ) : (
                    <Lock className="i" aria-hidden="true" />
                  )}
                  <span>{paying ? copy.payingLabel : "Complete payment"}</span>
                </button>
                <p className="sm">
                  {copy.note}
                  {testMode ? " Test mode — no real money is charged." : ""}
                </p>
              </>
            )}
          </section>
        </div>

        {whatsappHref ? (
          <section className="card cw" aria-labelledby="cpay-cw">
            <div>
              <h2 id="cpay-cw">
                <WhatsappLogo className="cwl" />
                Community WhatsApp
              </h2>
              <p>Stay connected for event updates, announcements and featured events.</p>
            </div>
            <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="cwb">
              <WhatsappLogo className="cwbl" />
              Join WhatsApp Community
            </a>
          </section>
        ) : null}

        <p className="foot">
          {reviewing
            ? `Questions about your ${reviewingRegistration ? "registration" : "payment"}? Contact ${organizerLabel}.`
            : `Something wrong with these details? Contact ${organizerLabel} before paying.`}
        </p>
        {hasOrganizerContact(organizerContact) ? (
          <OrganizerContact contact={organizerContact} className="mt-3" />
        ) : null}
      </div>
      {toast ? (
        <div className="cpay-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Register-page adapter: derives the screen from the payment context plus the
// submitted answers, and hands off to PayU through the existing checkout.

export function GatewayResumeScreen({
  context,
  registrationToken,
  rows = [],
  onBack,
  extra,
}: {
  context: PublicPaymentContext;
  registrationToken: string;
  rows?: readonly RowLike[];
  onBack?: () => void;
  extra?: Partial<CompletePaymentScreenProps>;
}) {
  const checkout = useDirectGatewayCheckout();
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const who = participantFromRows(rows);
  const shownError =
    error ??
    (failed && !checkout.redirecting
      ? (checkout.notice ?? "The payment could not be started. Please try again.")
      : null);
  return (
    <CompletePaymentScreen
      organizationName={context.instructions?.organizationName ?? null}
      reference={context.registration.reference}
      tournamentName={context.registration.tournamentName}
      participantName={who.name}
      participantContact={who.contact}
      formattedAmount={context.requirement.formattedAmount}
      currency={context.requirement.currency}
      testMode={context.gateway.mode === "test"}
      paying={checkout.redirecting}
      error={shownError}
      onBack={onBack}
      detailsToken={registrationToken}
      onPay={async () => {
        setError(null);
        setFailed(false);
        const ok = await checkout.go(context, registrationToken);
        if (!ok) setError(null);
        if (!ok) setFailed(true);
      }}
      {...extra}
    />
  );
}
