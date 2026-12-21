// Registration Center header phase control. Mirrors EventPhaseSelect so the
// lifecycle control looks and behaves the same across Events, Tournaments and
// the Registration Center.
//
// The phases are the existing registration_form statuses — no new state model,
// no new database field.

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { RegistrationFormStatus } from "@/services/registration/registration.types";

export const REGISTRATION_PHASES: RegistrationFormStatus[] = ["draft", "published", "closed"];

interface Props {
  status: RegistrationFormStatus;
  onStatusChange: (status: RegistrationFormStatus) => void;
  changingStatus?: boolean;
  /** Phases the backend cannot reach from the current status. */
  disabledPhases?: readonly RegistrationFormStatus[];
  /** `pill` renders the compact breadcrumb status chip. */
  variant?: "field" | "pill";
}

/** Phase colours: published reads live, closed reads stopped, draft reads neutral. */
const PILL_TONES: Readonly<Record<RegistrationFormStatus, string>> = {
  draft: "bg-surface-2 text-text-secondary",
  published: "bg-bg-success text-text-success",
  closed: "bg-bg-danger text-text-danger",
};

export function RegistrationPhaseSelect({
  status,
  onStatusChange,
  changingStatus,
  disabledPhases = [],
  variant = "field",
}: Props) {
  const pill = variant === "pill";
  return (
    <Select
      value={status}
      onValueChange={(v) => onStatusChange(v as RegistrationFormStatus)}
      disabled={changingStatus}
    >
      <SelectTrigger
        className={cn(
          pill
            ? "h-[22px] w-auto gap-1 rounded-full border-0 px-2.5 type-caption-1 font-medium capitalize shadow-none focus-visible:ring-1 " +
                PILL_TONES[status]
            : "w-48",
        )}
        aria-label="Registration phase"
      >
        {pill ? null : <span className="mr-1 type-caption-1 text-muted-foreground">Phase:</span>}
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {REGISTRATION_PHASES.map((s) => (
          <SelectItem key={s} value={s} disabled={s !== status && disabledPhases.includes(s)}>
            <span className="capitalize">{s}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
