// Single-page public registration checkout.
//
// The supplied reference layout is shared by desktop and mobile. Everything
// it renders is existing ChessManager state:
//   - fields            → the registration form builder (RegistrationFormRenderer)
//   - validation        → validateRegistrationAnswers (shared engine)
//   - tournaments       → the existing event tournament-selection engine
//   - pricing/terms     → the existing public payload
//   - onSubmit          → the existing submission/payment flow
//
// Colours use scoped semantic tokens; the submission flow is unchanged.

import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Calendar, CheckCircle2, Clock, ShieldCheck, Ticket, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { RegistrationReferenceShell } from "@/components/registration/public/RegistrationReferenceShell";
import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { TournamentSelectionSection } from "@/components/registration/public/TournamentSelectionSection";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { formatDirectoryAmount } from "@/lib/registration/directory";
import type { EventTournamentOption } from "@/lib/registration/eventEntries";
import type { TournamentSelectionConfig } from "@/lib/registration/tournamentSelection";
import type { NormalizedField } from "@/lib/registration/fieldRegistry";
import type { FieldValue } from "@/lib/registration/fieldTypes";
import {
  validateRegistrationAnswers,
  type RegistrationAnswers,
} from "@/lib/registration/validation";
import { EventMarkdown } from "@/lib/markdown/eventMarkdown";
import type { RegistrationCouponApplication } from "@/services/registration/registrationCoupon";

export interface CheckoutTarget {
  title: string;
  bannerUrl: string | null;
  date: string | null;
  time: string | null;
}

export interface CheckoutTournamentSelection {
  config: TournamentSelectionConfig;
  tournaments: readonly EventTournamentOption[];
  selectedIds: readonly string[];
  onToggle: (tournamentId: string) => void;
  /** Message from the existing count check, when the selection is invalid. */
  countMessage: string | null;
  countOk: boolean;
}

/** Shown instead of an amount while the confirmed fee is still loading. */
export const PRICING_PLACEHOLDER = "\u2014";

export interface RegistrationCheckoutPageProps {
  target: CheckoutTarget;
  fields: readonly NormalizedField[];
  answers: RegistrationAnswers;
  onChange: (key: string, value: FieldValue) => void;
  honeypot: string;
  onHoneypotChange: (value: string) => void;
  /** Null for a standalone tournament: no selection section is rendered. */
  tournamentSelection?: CheckoutTournamentSelection | null;
  /** Uses the event-only two-column information hierarchy. */
  eventLayout?: boolean;
  /** Standalone entry fee, already resolved by the caller. */
  entryFee?: number | null;
  /**
   * One event-level fee, charged once per registration. When set it replaces
   * any per-tournament pricing: selecting more tournaments never adds to it.
   */
  eventFee?: { amount: number; currency: string } | null;
  /**
   * True while the event-level fee is still being resolved. "Free" is only ever
   * shown for a confirmed zero amount, never as a loading placeholder.
   */
  pricingPending?: boolean;
  /** Pre-formatted entry-fee label from the existing payload, when available. */
  entryLabel?: string | null;
  currency?: string;
  terms?: string | null;
  couponEnabled?: boolean;
  couponApplication?: RegistrationCouponApplication | null;
  couponError?: string | null;
  couponPending?: boolean;
  onApplyCoupon?: (code: string) => void;
  onRemoveCoupon?: () => void;
  submitting?: boolean;
  /** Blocks the CTA (registration closed) with this message. */
  blockedReason?: string | null;
  /** Server-side failure surfaced above the form. */
  errorSlot?: ReactNode;
  /** Skips validation and just continues (registration already created). */
  locked?: boolean;
  onSubmit: () => void;
  /** Back to the public landing page so the player can re-check details. */
  onBack?: () => void;
  backLabel?: string;
}

function money(amount: number, currency: string): string {
  return formatDirectoryAmount(amount, currency);
}

export function deriveCheckoutPricing({
  eventFee,
  selectedTournamentTotal,
  hasTournamentSelection,
  entryFee,
  currency,
  selectionMissing,
  pricingPending,
  couponApplication,
  entryLabel,
}: {
  eventFee: { amount: number; currency: string } | null;
  selectedTournamentTotal: number;
  hasTournamentSelection: boolean;
  entryFee: number | null;
  currency: string;
  selectionMissing: boolean;
  pricingPending: boolean;
  couponApplication: RegistrationCouponApplication | null;
  entryLabel: string | null;
}) {
  const total = eventFee
    ? eventFee.amount
    : hasTournamentSelection
      ? selectedTournamentTotal
      : (entryFee ?? 0);
  const totalCurrency = eventFee?.currency ?? currency;
  const totalLabel =
    selectionMissing || pricingPending
      ? PRICING_PLACEHOLDER
      : couponApplication
        ? money(couponApplication.payable, couponApplication.currency)
        : total > 0
          ? eventFee || hasTournamentSelection
            ? money(total, totalCurrency)
            : (entryLabel ?? money(total, totalCurrency))
          : "Free";

  return { total, totalCurrency, totalLabel };
}

function OffersSection({
  application,
  error,
  pending,
  disabled,
  onApplyCoupon,
  onRemoveCoupon,
}: {
  application: RegistrationCouponApplication | null;
  error: string | null;
  pending: boolean;
  disabled: boolean;
  onApplyCoupon: (code: string) => void;
  onRemoveCoupon: () => void;
}) {
  const [code, setCode] = useState("");
  const [open, setOpen] = useState(false);
  const isOpen = open || Boolean(error);

  if (application) {
    return (
      <div className="coupon-applied" aria-live="polite">
        <span className="coupon-applied-label">
          <CheckCircle2 aria-hidden="true" size={18} />
          <span>
            {application.code} · {money(application.discount, application.currency)} off
          </span>
        </span>
        <Button
          type="button"
          variant="ghost"
          className="coupon-remove"
          onClick={() => {
            setCode("");
            onRemoveCoupon();
          }}
          disabled={disabled}
        >
          Remove
        </Button>
      </div>
    );
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        className="coupon-link"
        onClick={() => setOpen(true)}
        disabled={disabled}
      >
        <Ticket aria-hidden="true" size={18} />
        Have a coupon code?
      </button>
    );
  }

  return (
    <div className="coupon-field">
      <div className="coupon-actions">
        <label className="sr-only" htmlFor="registration-coupon-code">
          Coupon code
        </label>
        <input
          id="registration-coupon-code"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              onApplyCoupon(code);
            }
          }}
          placeholder="Enter coupon code"
          className="in min-w-0 flex-1"
          autoComplete="off"
          maxLength={64}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "registration-coupon-error" : undefined}
          disabled={disabled}
        />
        <Button
          type="button"
          onClick={() => onApplyCoupon(code)}
          className="coupon-apply"
          disabled={disabled || pending}
        >
          {pending ? "Checking…" : "Apply"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="coupon-close"
          aria-label="Close coupon field"
          onClick={() => {
            setOpen(false);
            setCode("");
          }}
          disabled={disabled || Boolean(error)}
        >
          <X aria-hidden="true" size={16} />
        </Button>
      </div>
      {error ? (
        <p id="registration-coupon-error" className="err" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function RegistrationCheckoutPage({
  target,
  fields,
  answers,
  onChange,
  honeypot,
  onHoneypotChange,
  tournamentSelection = null,
  eventLayout = false,
  entryFee = null,
  eventFee = null,
  pricingPending = false,
  entryLabel = null,
  currency = "INR",
  terms = null,
  couponEnabled = false,
  couponApplication = null,
  couponError = null,
  couponPending = false,
  onApplyCoupon = () => {},
  onRemoveCoupon = () => {},
  submitting = false,
  blockedReason = null,
  errorSlot = null,
  locked = false,
  onSubmit,
  onBack,
  backLabel = "Back to event",
}: RegistrationCheckoutPageProps) {
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const result = useMemo(() => validateRegistrationAnswers(fields, answers), [fields, answers]);

  const allErrors = useMemo(() => {
    if (result.ok) return {} as Record<string, string>;
    const map: Record<string, string> = {};
    for (const issue of result.issues) {
      if (issue.path && map[issue.path] === undefined) map[issue.path] = issue.message;
    }
    return map;
  }, [result]);

  const visibleErrors = useMemo(() => {
    if (attempted) return allErrors;
    const map: Record<string, string> = {};
    for (const [key, message] of Object.entries(allErrors)) {
      if (touched[key]) map[key] = message;
    }
    return map;
  }, [allErrors, attempted, touched]);

  const selectedTournaments = tournamentSelection
    ? tournamentSelection.tournaments.filter((option) =>
        tournamentSelection.selectedIds.includes(option.tournament_id),
      )
    : [];
  const playerFields = eventLayout
    ? fields.filter((field) => field.system || ["full_name", "email", "phone"].includes(field.key))
    : fields;
  const additionalFields = eventLayout
    ? fields.filter(
        (field) => !field.system && !["full_name", "email", "phone"].includes(field.key),
      )
    : [];

  const selectionMissing =
    tournamentSelection !== null &&
    tournamentSelection !== undefined &&
    tournamentSelection.config.mode !== "none" &&
    !tournamentSelection.countOk;
  const selectionPrompt =
    tournamentSelection?.config.mode === "single"
      ? (tournamentSelection.countMessage ?? "Select one tournament to continue.")
      : (tournamentSelection?.countMessage ?? "Select at least one tournament to continue.");
  // One event fee wins over any per-tournament amount: the event is the thing
  // being paid for, not each selected section. The total label is shared with
  // the mobile sticky footer and never formats a selection error as money.
  const pricing = deriveCheckoutPricing({
    eventFee,
    selectedTournamentTotal: selectedTournaments.reduce(
      (sum, option) => sum + (option.entry_fee ?? 0),
      0,
    ),
    hasTournamentSelection: tournamentSelection !== null,
    entryFee,
    currency,
    selectionMissing,
    pricingPending,
    couponApplication,
    entryLabel,
  });
  const { total, totalCurrency, totalLabel } = pricing;
  const hasPayment = !selectionMissing && total > 0;
  // Until the amount is confirmed there is no "Free": show a placeholder.
  const amountLabel = (label: string) => (pricingPending ? PRICING_PLACEHOLDER : label);
  const submitLabel = pricingPending
    ? "Loading…"
    : hasPayment
      ? "Proceed to Payment"
      : "Complete Registration";
  const missing = [
    !result.ok && "your details",
    tournamentSelection && !tournamentSelection.countOk && "a tournament",
    terms && !termsAccepted && "the terms",
  ].filter(Boolean);
  const selectionError = selectionMissing ? selectionPrompt : null;

  function handleChange(key: string, value: FieldValue) {
    setTouched((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
    onChange(key, value);
  }

  function handleSubmit() {
    setAttempted(true);
    if (submitting || blockedReason) return;
    if (locked) {
      onSubmit();
      return;
    }
    if (!result.ok) return;
    if (
      tournamentSelection &&
      tournamentSelection.config.mode !== "none" &&
      !tournamentSelection.countOk
    )
      return;
    if (terms && !termsAccepted) {
      setTermsError("Please accept the Terms & Conditions to continue.");
      return;
    }
    setTermsError(null);
    onSubmit();
  }

  return (
    <RegistrationReferenceShell>
      <main id="v2">
        {onBack && (
          <Button type="button" variant="ghost" className="back" onClick={onBack}>
            <ArrowLeft size={18} />
            {backLabel}
          </Button>
        )}
        <header className="hd">
          <div>
            <p className="eyebrow">{target.title}</p>
            <h1>Register</h1>
          </div>
        </header>
        {errorSlot && <div className="mb-4">{errorSlot}</div>}
        <div className="fm">
          <div className="col">
            <section className="card">
              <h2 className="ct">Player details</h2>
              <p className="sub">
                {locked
                  ? "Your details have been submitted. Contact the organizer if anything needs to change."
                  : "Fields marked with an asterisk are required."}
              </p>
              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  handleSubmit();
                }}
              >
                <RegistrationFormRenderer
                  fields={playerFields}
                  answers={answers}
                  onChange={handleChange}
                  errors={locked ? {} : visibleErrors}
                  disabled={locked || submitting}
                  twoColumn
                  className="field-grid"
                />
                <div aria-hidden="true" className="sr-only">
                  <label htmlFor="website-url">Website</label>
                  <input
                    id="website-url"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(event) => onHoneypotChange(event.target.value)}
                  />
                </div>
              </form>
            </section>
            {tournamentSelection && (
              <section className="card">
                <TournamentSelectionSection
                  tournaments={tournamentSelection.tournaments}
                  selection={tournamentSelection.config}
                  selectedIds={tournamentSelection.selectedIds}
                  onToggle={tournamentSelection.onToggle}
                  showFees={eventFee === null}
                  disabled={locked || submitting || blockedReason !== null}
                  embedded
                />
              </section>
            )}
            {additionalFields.length > 0 && (
              <section className="card">
                <h2 className="ct">Registration information</h2>
                <p className="sub">Additional details requested by the organizer.</p>
                <RegistrationFormRenderer
                  fields={additionalFields}
                  answers={answers}
                  onChange={handleChange}
                  errors={locked ? {} : visibleErrors}
                  disabled={locked || submitting}
                  twoColumn
                  className="field-grid"
                />
              </section>
            )}
          </div>
          <aside className="card dark sum">
            <h2 className="ct" aria-label="Registration Summary">
              Registration
              <br />
              summary
            </h2>
            <div className="ev">
              {target.bannerUrl ? (
                <span className="thumb hatch">
                  <img src={target.bannerUrl} alt="" />
                </span>
              ) : (
                <span className="thumb hatch" />
              )}
              <div>
                <strong>{target.title}</strong>
                {target.date && (
                  <small>
                    <Calendar size={14} />
                    {target.date}
                  </small>
                )}
                {target.time && (
                  <small>
                    <Clock size={14} />
                    {target.time}
                  </small>
                )}
              </div>
            </div>
            <div className="ln">
              <span>{couponApplication ? "Entry fee" : "Entry"}</span>
              <div className="m">
                {selectionMissing ? (
                  "Select a tournament"
                ) : couponApplication ? (
                  money(couponApplication.entryFee, couponApplication.currency)
                ) : eventFee ? (
                  <>
                    {selectedTournaments.map((option) => (
                      <div key={option.tournament_id}>{option.name}</div>
                    ))}
                    <div>{money(eventFee.amount, eventFee.currency)}</div>
                  </>
                ) : tournamentSelection ? (
                  selectedTournaments.length > 0 ? (
                    selectedTournaments.map((option) => (
                      <div key={option.tournament_id}>
                        {option.name}
                        {" · "}
                        {option.entry_fee > 0 ? money(option.entry_fee, option.currency) : "Free"}
                      </div>
                    ))
                  ) : (
                    "No tournaments selected."
                  )
                ) : (
                  amountLabel(total > 0 ? (entryLabel ?? money(total, totalCurrency)) : "Free")
                )}
              </div>
            </div>
            {couponEnabled && (
              <div className="coupon-offer" aria-label="Coupon code">
                <OffersSection
                  application={couponApplication}
                  error={couponError}
                  pending={couponPending}
                  disabled={locked || submitting || blockedReason !== null || pricingPending}
                  onApplyCoupon={onApplyCoupon}
                  onRemoveCoupon={onRemoveCoupon}
                />
              </div>
            )}
            {couponApplication && !selectionMissing && (
              <div className="ln">
                <span>Coupon discount</span>
                <div className="m">
                  −{money(couponApplication.discount, couponApplication.currency)}
                </div>
              </div>
            )}
            <div className="ln">
              <span>{couponApplication && !selectionMissing ? "Final payable" : "Total"}</span>
              <strong className="tot">{totalLabel}</strong>
            </div>
            {selectionError ? (
              <p className="selection-warning" role="alert">
                {selectionError}
              </p>
            ) : null}
            {terms && (
              <label className="agree">
                <input
                  className="cb"
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(event) => setTermsAccepted(event.target.checked)}
                />
                <span>
                  I agree to the{" "}
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={(event) => {
                      event.preventDefault();
                      setTermsOpen(true);
                    }}
                  >
                    Terms &amp; conditions
                  </Button>
                </span>
              </label>
            )}
            {termsError && <p className="err">{termsError}</p>}
            {blockedReason && <p className="m mb-3">{blockedReason}</p>}
            <Button
              type="button"
              className="cta"
              onClick={handleSubmit}
              disabled={submitting || pricingPending || blockedReason !== null || selectionMissing}
              loading={submitting}
            >
              {submitting ? "Submitting…" : submitLabel}
            </Button>
            <p className="hint" aria-live="polite">
              {!locked && missing.length ? `Still needed: ${missing.join(", ")}.` : ""}
            </p>
            <div className="secure">
              <ShieldCheck size={18} />
              Secure registration
            </div>
          </aside>
        </div>
        <div className="stick checkout-stick">
          <div>
            <small>{couponApplication ? "Final payable" : "Total"}</small>
            <b>{totalLabel}</b>
          </div>
          <Button
            type="button"
            className="cta"
            onClick={handleSubmit}
            disabled={submitting || pricingPending || blockedReason !== null || selectionMissing}
            loading={submitting}
            aria-label={`Mobile ${submitLabel}`}
          >
            {submitting ? "Submitting…" : submitLabel}
          </Button>
        </div>
        {terms && (
          <ResponsiveDialog open={termsOpen} onOpenChange={setTermsOpen} title="Terms & Conditions">
            <div className="max-h-[60vh] overflow-y-auto p-4">
              <EventMarkdown source={terms} />
            </div>
            <Button type="button" variant="outline" onClick={() => setTermsOpen(false)}>
              Close
            </Button>
          </ResponsiveDialog>
        )}
      </main>
    </RegistrationReferenceShell>
  );
}
