// Mobile player-details screen (screen 2 of the approved mobile reference).
//
// Takes exactly the props the desktop `RegistrationCheckoutPage` receives, so
// validation (`validateRegistrationAnswers`), the event tournament-selection
// engine, pricing, terms and the submission callback are the existing ones.

import { useMemo, useState } from "react";
import { Calendar, Lock } from "lucide-react";

import { MobileFields } from "./MobileFields";
import { MobileNotice, MobilePrimaryButton, MobileScreen, MobileTopBar } from "./MobileScreen";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import {
  deriveCheckoutPricing,
  type RegistrationCheckoutPageProps,
} from "../RegistrationCheckoutPage";
import { formatDirectoryAmount } from "@/lib/registration/directory";
import { validateRegistrationAnswers } from "@/lib/registration/validation";
import { EventMarkdown } from "@/lib/markdown/eventMarkdown";

function money(amount: number, currency: string): string {
  return formatDirectoryAmount(amount, currency);
}

export function MobileCheckout({
  target,
  fields,
  answers,
  onChange,
  honeypot,
  onHoneypotChange,
  tournamentSelection = null,
  entryFee = null,
  eventFee = null,
  pricingPending = false,
  entryLabel = null,
  currency = "INR",
  couponApplication = null,
  terms = null,
  submitting = false,
  blockedReason = null,
  errorSlot = null,
  locked = false,
  onSubmit,
  onBack,
  backLabel = "Back",
}: RegistrationCheckoutPageProps) {
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);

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

  const selectionMissing =
    tournamentSelection !== null &&
    tournamentSelection !== undefined &&
    tournamentSelection.config.mode !== "none" &&
    !tournamentSelection.countOk;
  const selectionPrompt =
    tournamentSelection?.config.mode === "single"
      ? (tournamentSelection.countMessage ?? "Select one tournament to continue.")
      : (tournamentSelection?.countMessage ?? "Select at least one tournament to continue.");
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
  const amountLabel = (label: string) => (pricingPending ? "—" : label);
  const submitLabel = pricingPending
    ? "Loading…"
    : hasPayment
      ? "Proceed to Payment"
      : "Complete Registration";
  const selectionError = selectionMissing ? selectionPrompt : null;

  function handleChange(key: string, value: Parameters<typeof onChange>[1]) {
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
    <MobileScreen
      footer={
        <MobilePrimaryButton
          label={submitLabel}
          onClick={handleSubmit}
          disabled={submitting || pricingPending || blockedReason !== null || selectionMissing}
          footnote={
            <>
              <Lock aria-hidden="true" size={11} />
              {selectionMissing
                ? `Total ${totalLabel}`
                : hasPayment
                  ? `Total ${totalLabel} · Pay in the next step`
                  : "Your details are only shared with the organizer"}
            </>
          }
        />
      }
    >
      <MobileTopBar backLabel={backLabel} onBack={onBack} />

      <div className="rm-page-head">
        <h1 className="rm-page-title">Player details</h1>
        <p className="rm-page-sub">
          {locked
            ? "Your details have been submitted. Contact the organizer if anything needs to change."
            : "Fields marked with an asterisk are required."}
        </p>
      </div>

      {errorSlot ? <div style={{ margin: "12px 16px 0 16px" }}>{errorSlot}</div> : null}
      {blockedReason ? (
        <div style={{ marginTop: 12 }}>
          <MobileNotice title="Registration closed" body={blockedReason} tone="error" />
        </div>
      ) : null}

      <p className="rm-group-label">Your information</p>
      <MobileFields
        fields={fields}
        answers={answers}
        onChange={handleChange}
        errors={locked ? {} : visibleErrors}
        disabled={locked || submitting}
      />

      {/* Honeypot — hidden from humans and assistive tech. */}
      <div aria-hidden="true" className="sr-only">
        <label htmlFor="website-url-mobile">Website</label>
        <input
          id="website-url-mobile"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(event) => onHoneypotChange(event.target.value)}
        />
      </div>

      {tournamentSelection ? (
        <>
          <p className="rm-group-label">Select tournaments</p>
          <div className="rm-group">
            {tournamentSelection.tournaments.map((option) => {
              const checked = tournamentSelection.selectedIds.includes(option.tournament_id);
              return (
                <button
                  type="button"
                  key={option.tournament_id}
                  className="rm-row"
                  style={{ width: "100%", background: "none", textAlign: "left" }}
                  disabled={locked || submitting || blockedReason !== null}
                  onClick={() => tournamentSelection.onToggle(option.tournament_id)}
                >
                  <span className={checked ? "rm-checkbox rm-checked" : "rm-checkbox"} />
                  <span className="rm-row-main">
                    <span className="rm-row-title">{option.name}</span>
                  </span>
                  {eventFee ? null : (
                    <span className="rm-row-value">
                      {option.entry_fee > 0 ? money(option.entry_fee, option.currency) : "Free"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      ) : null}

      <p className="rm-group-label">Registration summary</p>
      <div className="rm-card">
        <div className="rm-summary-event">
          {target.bannerUrl ? (
            <img className="rm-summary-thumb" src={target.bannerUrl} alt="" />
          ) : null}
          <div style={{ minWidth: 0 }}>
            <p className="rm-summary-event-name">{target.title}</p>
            {target.date ? (
              <p className="rm-summary-event-date">
                <Calendar aria-hidden="true" size={11} />
                {target.date}
                {target.time ? ` · ${target.time}` : ""}
              </p>
            ) : null}
          </div>
        </div>

        {selectionMissing ? (
          <div className="rm-summary-row">
            <span>Entry</span>
            <span>Select a tournament</span>
          </div>
        ) : eventFee ? (
          <div className="rm-summary-row">
            <span>Entry</span>
            <span>
              {selectedTournaments.map((option) => option.name).join(", ")}
              {selectedTournaments.length > 0 ? " · " : ""}
              {amountLabel(money(eventFee.amount, eventFee.currency))}
            </span>
          </div>
        ) : tournamentSelection ? (
          selectedTournaments.length > 0 ? (
            selectedTournaments.map((option) => (
              <div className="rm-summary-row" key={option.tournament_id}>
                <span>{option.name}</span>
                <span>
                  {option.entry_fee > 0 ? money(option.entry_fee, option.currency) : "Free"}
                </span>
              </div>
            ))
          ) : (
            <div className="rm-summary-row">
              <span>No tournaments selected</span>
              <span>—</span>
            </div>
          )
        ) : (
          <div className="rm-summary-row">
            <span>Entry</span>
            <span>
              {amountLabel(total > 0 ? (entryLabel ?? money(total, totalCurrency)) : "Free")}
            </span>
          </div>
        )}

        <div className="rm-summary-row rm-total">
          <span>Total</span>
          <span>{totalLabel}</span>
        </div>
        {selectionError ? (
          <p className="rm-error rm-summary-warning" role="alert">
            {selectionError}
          </p>
        ) : null}

        {terms ? (
          <>
            <button
              type="button"
              className="rm-agree-row"
              aria-pressed={termsAccepted}
              onClick={() => setTermsAccepted((value) => !value)}
            >
              <span className={termsAccepted ? "rm-checkbox rm-checked" : "rm-checkbox"} />
              <span>I agree to the Terms &amp; Conditions of this registration.</span>
            </button>
            <button type="button" className="rm-read-more" onClick={() => setTermsOpen(true)}>
              Read Terms &amp; Conditions
            </button>
          </>
        ) : null}
        {termsError ? <p className="rm-error">{termsError}</p> : null}
      </div>

      {terms ? (
        <ResponsiveDialog open={termsOpen} onOpenChange={setTermsOpen} title="Terms & Conditions">
          <div className="max-h-[60vh] overflow-y-auto rounded-lg border p-4">
            <EventMarkdown source={terms} className="text-foreground/90 text-sm leading-6" />
          </div>
          <Button type="button" variant="outline" onClick={() => setTermsOpen(false)}>
            Close
          </Button>
        </ResponsiveDialog>
      ) : null}

      <div style={{ height: 20 }} />
    </MobileScreen>
  );
}
