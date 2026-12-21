// Registration workspace — shared status labels / pill tones.

import type { CenterPillTone } from "@/components/registration/center/CenterShell";
import type { RegistrationFormStatus } from "@/services/registration/registration.types";

export const STATUS_TONES: Record<RegistrationFormStatus, CenterPillTone> = {
  draft: "neutral",
  published: "success",
  closed: "warning",
};

export const STATUS_LABELS: Record<RegistrationFormStatus, string> = {
  draft: "Draft",
  published: "Published",
  closed: "Closed",
};
