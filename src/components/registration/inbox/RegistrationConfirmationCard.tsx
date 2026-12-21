// Phase 4 — the confirmation card (ADR-0031).
//
// Presentation only. Every value rendered here — state, blockers, next action,
// readiness — comes from the pure engine via the server function. The Confirm
// button is enabled solely by `confirmation.canConfirm`, so the UI can never
// offer a confirmation the registration machine would refuse.

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { CONFIRMATION_STATE_LABELS } from "@/lib/registration/confirmation";
import type { ConfirmationStateResult } from "@/services/registration/registrationConfirmation.functions";

export interface RegistrationConfirmationCardProps {
  state: ConfirmationStateResult | null;
  loading: boolean;
  pending: boolean;
  onConfirm: () => void;
}

export function RegistrationConfirmationCard({
  state,
  loading,
  pending,
  onConfirm,
}: RegistrationConfirmationCardProps) {
  if (loading || !state) return null;
  const { confirmation } = state;
  // Manual / auto forms keep the Phase 2 approve action untouched.
  if (confirmation.state === "not_applicable") return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <CardTitle className="type-callout">Registration confirmation</CardTitle>
        <Badge variant={confirmation.state === "confirmed" ? "default" : "secondary"}>
          {CONFIRMATION_STATE_LABELS[confirmation.state]}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground type-caption-1 uppercase tracking-wide">
              Readiness
            </span>
            <span className="type-subheadline font-medium">{confirmation.readinessScore}%</span>
          </div>
          <Progress
            value={confirmation.readinessScore}
            aria-label={`Confirmation readiness ${confirmation.readinessScore} percent`}
          />
        </div>

        <div>
          <p className="type-subheadline font-medium">{confirmation.nextAction.label}</p>
          <p className="text-muted-foreground type-subheadline">
            {confirmation.nextAction.description}
          </p>
        </div>

        {state.registrationNumber ? (
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground type-subheadline">Registration number</span>
            <code className="bg-muted rounded px-2 py-1 type-subheadline font-semibold tracking-widest">
              {state.registrationNumber}
            </code>
          </div>
        ) : null}

        {confirmation.blockers.length > 0 ? (
          <ul className="space-y-1 type-subheadline" aria-label="Confirmation blockers">
            {confirmation.blockers.map((blocker) => (
              <li key={blocker.code} className="flex gap-2">
                <span className="text-muted-foreground type-caption-1 uppercase tracking-wide">
                  {blocker.owner}
                </span>
                <span>{blocker.message}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {confirmation.state === "confirmed" ? null : confirmation.canConfirm ? (
          <Button
            type="button"
            className="min-h-11"
            disabled={!confirmation.canConfirm || pending}
            onClick={onConfirm}
          >
            {pending ? "Confirming…" : "Confirm registration"}
          </Button>
        ) : (
          // Phase 4.2: approving the payment confirms the registration in the
          // same transaction, so there is no second approval to offer here.
          <p className="text-muted-foreground type-caption-1">
            Approving the payment confirms this registration automatically.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
