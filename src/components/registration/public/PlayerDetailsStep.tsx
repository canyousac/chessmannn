// Phase 5 — Step 1 of the two-step public registration flow.
//
// Structure follows the uploaded paper-form reference (a single centred card:
// participant details, inline errors, a prominent primary action), but every
// field is engine-driven: the organizer's configured registration form decides
// which participant fields exist (name, email, phone, college, branch, year,
// accommodation, …). Nothing is hardcoded here.
//
// Validation is the shared engine (`validateRegistrationAnswers`); "Next" stays
// disabled until the configured requirements are satisfied.

import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { TournamentOverview } from "@/components/registration/public/TournamentOverview";
import type { NormalizedField } from "@/lib/registration/fieldRegistry";
import type { FieldValue } from "@/lib/registration/fieldTypes";
import {
  validateRegistrationAnswers,
  type RegistrationAnswers,
} from "@/lib/registration/validation";
import type { PublicRegistrationView } from "@/services/registration/publicRegistration.types";

export interface PlayerDetailsStepProps {
  view: PublicRegistrationView;
  fields: readonly NormalizedField[];
  answers: RegistrationAnswers;
  onChange: (key: string, value: FieldValue) => void;
  onNext: () => void;
  submitting: boolean;
  /** True once the registration has been created; answers become read-only. */
  locked: boolean;
  honeypot: string;
  onHoneypotChange: (value: string) => void;
  /** Optional Back action (e.g. returning to the event tournament picker). */
  onBack?: () => void;
  /**
   * Extra content rendered inside the details card, below the configured
   * fields. Used by event forms for the inline tournament selection.
   */
  extraSection?: ReactNode;
  /** Blocks "Next" with this message while the extra section is incomplete. */
  extraBlocked?: string | null;
  /** Called when "Next" is pressed while `extraBlocked` is set. */
  onExtraBlocked?: () => void;
}

export function PlayerDetailsStep({
  view,
  fields,
  answers,
  onChange,
  onNext,
  submitting,
  locked,
  honeypot,
  onHoneypotChange,
  onBack,
  extraSection,
  extraBlocked = null,
  onExtraBlocked,
}: PlayerDetailsStepProps) {
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);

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

  const errorCount = Object.keys(allErrors).length;
  const canContinue =
    (result.ok && extraBlocked === null && !submitting && view.acceptingSubmissions) || locked;

  function handleChange(key: string, value: FieldValue) {
    setTouched((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
    onChange(key, value);
  }

  function handleNext() {
    setAttempted(true);
    if (locked) {
      onNext();
      return;
    }
    if (extraBlocked !== null) {
      onExtraBlocked?.();
      return;
    }
    if (result.ok) onNext();
  }

  return (
    <div className="space-y-5">
      <TournamentOverview view={view} />

      <Card className="rounded-xl py-4 gap-3">
        <CardHeader className="gap-1 pb-0">
          <CardTitle className="text-base">Player details</CardTitle>
          <p className="text-muted-foreground text-xs">
            {locked
              ? "Your details have been submitted. Contact the organizer if anything needs to change."
              : "Fields marked with an asterisk are required."}
          </p>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              handleNext();
            }}
          >
            <RegistrationFormRenderer
              fields={fields}
              answers={answers}
              onChange={handleChange}
              errors={locked ? {} : visibleErrors}
              disabled={locked || submitting}
              twoColumn
            />

            {extraSection}

            {/* Honeypot — hidden from humans and assistive tech, visible to bots. */}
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

            <div aria-live="polite" className="sr-only">
              {attempted && errorCount > 0
                ? `${errorCount} field${errorCount === 1 ? "" : "s"} need attention.`
                : ""}
            </div>
          </form>
        </CardContent>
      </Card>

      {attempted && errorCount > 0 && !locked ? (
        <p className="text-destructive text-sm">
          Please fix the highlighted {errorCount === 1 ? "field" : "fields"} before continuing.
        </p>
      ) : null}

      <div className="bg-background/95 sticky bottom-0 -mx-4 flex items-center gap-3 border-t px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:justify-end sm:border-0 sm:px-0 sm:py-0 sm:backdrop-blur-none">
        {onBack ? (
          <Button type="button" variant="outline" className="min-h-11 sm:mr-auto" onClick={onBack}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back
          </Button>
        ) : null}
        <Button
          type="button"
          className="min-h-11 flex-1 sm:flex-none sm:min-w-32"
          onClick={handleNext}
          disabled={!canContinue}
        >
          {submitting ? "Submitting…" : "Next"}
          {submitting ? null : <ArrowRight aria-hidden="true" className="size-4" />}
        </Button>
      </div>
    </div>
  );
}
