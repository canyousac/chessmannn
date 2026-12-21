// Phase 2.5 — badge chips for the organizer inbox.
//
// Badge derivation is the engine's job (`deriveBadges`); this component only
// paints what it is given.

import { CenterPill, type CenterPillTone } from "@/components/registration/center/CenterShell";
import { BADGE_LABELS, registrationStageLabel, type InboxBadge } from "@/lib/registration/inbox";
import type { RegistrationStatus } from "@/lib/registration/status";

import { workflowBadgeLabel } from "./reviewRouting";

const TONES: Readonly<Record<InboxBadge, CenterPillTone>> = {
  new: "accent",
  duplicate: "danger",
  waitlisted: "warning",
  edited: "neutral",
  incomplete: "danger",
  event_entry: "neutral",
};

export interface InboxBadgesProps {
  badges: readonly InboxBadge[];
  className?: string;
}

export function InboxBadges({ badges, className }: InboxBadgesProps) {
  if (badges.length === 0) return null;
  return (
    <span className={className ?? "flex flex-wrap gap-1"}>
      {badges.map((badge) => (
        <CenterPill key={badge} tone={TONES[badge]} className="type-caption-2">
          {BADGE_LABELS[badge]}
        </CenterPill>
      ))}
    </span>
  );
}

export function StatusBadge({
  status,
  paymentStatus,
}: {
  status: string;
  paymentStatus?: string | null;
}) {
  const tone: CenterPillTone =
    status === "approved" || status === "checked_in"
      ? "success"
      : status === "rejected" || status === "cancelled"
        ? "danger"
        : "warning";
  const workflow = workflowBadgeLabel({ status, payment_status: paymentStatus ?? null });
  return (
    <CenterPill tone={tone}>
      {workflow ?? registrationStageLabel(status as RegistrationStatus, paymentStatus)}
    </CenterPill>
  );
}
