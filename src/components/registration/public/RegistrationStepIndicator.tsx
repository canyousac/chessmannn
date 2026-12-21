// Phase 5 — two-step public registration indicator.
//
// Presentation only: the route owns the step machine. A compact labelled
// stepper that matches the public Event pages: a dot per step, the step label
// beside it and a hairline connector between them. Stacks on narrow screens.

import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

export const TWO_STEP_LABELS = ["Player Details", "Payment"] as const;

export type TwoStepIndex = 0 | 1;

export interface RegistrationStepIndicatorProps {
  /** Zero-based index of the active step. */
  current: TwoStepIndex;
  /** Labels are no longer rendered visually; kept for API compatibility. */
  labels?: readonly string[];
}

export function RegistrationStepIndicator({
  current,
  labels = TWO_STEP_LABELS,
}: RegistrationStepIndicatorProps) {
  return (
    <nav aria-label="Registration progress">
      <ol className="flex w-full items-center gap-2 sm:gap-3" role="list">
        {labels.map((label, index) => {
          const done = index < current;
          const active = index === current;
          return (
            <li
              key={label}
              aria-current={active ? "step" : undefined}
              className="flex min-w-0 items-center gap-2 last:flex-none [&:not(:last-child)]:flex-1"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-medium transition-colors",
                  active
                    ? "bg-foreground text-background"
                    : done
                      ? "bg-success text-success-foreground"
                      : "border-border text-muted-foreground border bg-transparent",
                )}
              >
                {done ? <Check className="size-3.5" /> : index + 1}
              </span>
              <span
                className={cn(
                  "truncate text-sm",
                  active
                    ? "text-foreground font-medium"
                    : done
                      ? "text-foreground font-medium"
                      : "text-muted-foreground",
                )}
              >
                {label}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "ml-1 hidden h-px flex-1 sm:block",
                  done ? "bg-success/60" : "bg-border",
                )}
              />
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
