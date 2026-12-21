// Public Event / Tournament landing page.
//
// Presentation only — a 1:1 port of the approved `PublicEventPage` reference
// implementation (layout, grid areas, spacing and interactions preserved).
// Every value arrives through `target`, built by the adapters in
// `@/lib/registration/publicLandingTarget` from the existing public queries.
// "Register Now" is the only entry point into the untouched registration flow.

import type { PublicAttendees } from "@/services/registration/publicAttendees.functions";
import { RegistrationReferenceLanding } from "@/components/registration/public/RegistrationReferenceLanding";

/* ---------------- types ---------------- */

export type PublicLandingStatus = "open" | "closed" | "draft" | "completed";

export interface PublicLandingTarget {
  type: "tournament" | "event";
  category: "Tournament" | "Event";
  title: string;
  bannerUrl: string | null;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  location: { venue: string | null; city: string | null };
  eventType: string | null;
  languages: string[];
  description: string | null;
  terms: string | null;
  whatsappUrl?: string | null;
  organizer: {
    name: string;
    avatarUrl: string | null;
    verified: boolean;
    tagline: string | null;
    instagramUrl: string | null;
    websiteUrl: string | null;
  };
  registration: {
    status: PublicLandingStatus;
    priceLabel: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
  };
  /** Resolved map link; null keeps the directions button hidden. */
  directionsUrl: string | null;
  /** Recent registrants preview; omitted hides the "Event Attendees" strip. */
  attendees?: PublicAttendees | null;
}

/* ---------------- shared bits ---------------- */

export interface PublicEventLandingProps {
  target: PublicLandingTarget;
  onRegister: () => void;
  onShare: () => void;
  onDirections: () => void;
}

export function PublicEventLanding({
  target,
  onRegister,
  onShare,
  onDirections,
}: PublicEventLandingProps) {
  return (
    <RegistrationReferenceLanding
      target={target}
      onRegister={onRegister}
      onShare={onShare}
      onDirections={onDirections}
    />
  );
}
