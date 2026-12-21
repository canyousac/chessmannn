// Registration Center — the canonical registration lifecycle strip.
//
// Presentation only. Every step is derived from facts the detail payload
// already carries (status, payment status, registration number, player and
// enrollment ids, plus the recorded event trail). Nothing here writes, decides
// or re-implements a workflow — it only paints the one workflow that exists:
//
//   Registration Submitted → Payment Submitted → Payment Approved →
//   Registration Approved → Registration Number → Player Created →
//   Tournament Enrollment

import { Check, Circle, Minus, X } from "lucide-react";

import { cn } from "@/lib/utils";
import type { TimelineItem } from "@/lib/registration/inbox";
import type { RegistrationDetail } from "@/services/registration/registrationInbox.functions";

type StepState = "done" | "current" | "blocked" | "skipped" | "todo";

interface LifecycleStep {
  key: string;
  label: string;
  state: StepState;
  at: string | null;
}

function eventAt(timeline: readonly TimelineItem[], ...types: string[]): string | null {
  for (const item of timeline) {
    if (types.includes(item.eventType)) return item.at;
  }
  return null;
}

export function buildLifecycle(detail: RegistrationDetail): readonly LifecycleStep[] {
  const registration = detail.registration;
  const timeline = detail.timeline;
  const payment = registration.payment_status;
  const approved = registration.status === "approved" || registration.status === "checked_in";
  const rejected = registration.status === "rejected" || registration.status === "cancelled";

  const paymentRequired = payment !== null;
  const proofSubmitted =
    payment === "pending_verification" || payment === "approved" || payment === "rejected";
  const paymentApproved = payment === "approved";
  const paymentRejected = payment === "rejected";

  const steps: LifecycleStep[] = [
    {
      key: "submitted",
      label: "Registration submitted",
      state: "done",
      at: eventAt(timeline, "submitted") ?? registration.submitted_at,
    },
    {
      key: "payment_submitted",
      label: paymentRequired ? "Payment submitted" : "Payment not required",
      state: !paymentRequired ? "skipped" : proofSubmitted ? "done" : "current",
      at: eventAt(timeline, "payment_uploaded"),
    },
    {
      key: "payment_approved",
      label: paymentRejected ? "Payment rejected" : "Payment approved",
      state: !paymentRequired
        ? "skipped"
        : paymentRejected
          ? "blocked"
          : paymentApproved
            ? "done"
            : proofSubmitted
              ? "current"
              : "todo",
      at: eventAt(timeline, "payment_verified"),
    },
    {
      key: "registration_approved",
      label: rejected ? "Registration rejected" : "Registration approved",
      state: rejected ? "blocked" : approved ? "done" : "todo",
      at: eventAt(timeline, "approved") ?? registration.reviewed_at,
    },
    {
      key: "registration_number",
      label: "Registration number generated",
      state: registration.registration_number !== null ? "done" : "todo",
      at: null,
    },
    {
      key: "player",
      label: "Player created",
      state: registration.player_id !== null ? "done" : "todo",
      at: null,
    },
    {
      key: "enrollment",
      label: "Tournament enrollment",
      state: registration.tournament_player_id !== null ? "done" : "todo",
      at: eventAt(timeline, "enrolled"),
    },
  ];

  // A tournament entry of an event registration has no payment of its own: the
  // parent owns it (shown in the payment panel), so no payment steps here.
  const visible = detail.parent
    ? steps.filter((step) => step.key !== "payment_submitted" && step.key !== "payment_approved")
    : steps;

  // Only the first outstanding step is "current"; everything after it is "todo".
  let seenCurrent = false;
  return visible.map((step) => {
    if (step.state === "done" || step.state === "skipped" || step.state === "blocked") return step;
    if (!seenCurrent) {
      seenCurrent = true;
      return { ...step, state: "current" as const };
    }
    return { ...step, state: "todo" as const };
  });
}

const ICONS: Record<StepState, typeof Check> = {
  done: Check,
  current: Circle,
  blocked: X,
  skipped: Minus,
  todo: Circle,
};

const TONES: Record<StepState, string> = {
  done: "border-primary bg-primary text-primary-foreground",
  current: "border-primary text-primary",
  blocked: "border-destructive text-destructive",
  skipped: "border-border text-muted-foreground",
  todo: "border-border text-muted-foreground",
};

export function RegistrationLifecycle({ detail }: { detail: RegistrationDetail }) {
  const steps = buildLifecycle(detail);

  return (
    <ol className="space-y-0">
      {steps.map((step, index) => {
        const Icon = ICONS[step.state];
        const last = index === steps.length - 1;
        return (
          <li key={step.key} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border",
                  TONES[step.state],
                )}
              >
                <Icon className="size-3" aria-hidden="true" />
              </span>
              {last ? null : <span className="bg-border w-px flex-1" aria-hidden="true" />}
            </div>
            <div className={cn("min-w-0 pb-4", last && "pb-0")}>
              <p
                className={cn(
                  "type-subheadline",
                  step.state === "done" || step.state === "current"
                    ? "font-medium"
                    : "text-muted-foreground",
                )}
              >
                {step.label}
              </p>
              {step.at ? (
                <time className="text-muted-foreground type-caption-1" dateTime={step.at}>
                  {new Date(step.at).toLocaleString()}
                </time>
              ) : (
                <span className="text-muted-foreground type-caption-1">
                  {step.state === "skipped"
                    ? "Not applicable"
                    : step.state === "done"
                      ? "Completed"
                      : step.state === "blocked"
                        ? "Stopped here"
                        : "Pending"}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
