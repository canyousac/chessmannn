// Public landing page shown BEFORE any registration field.
//
// Presentation only: this is a thin adapter that renders the approved
// `PublicEventLanding` layout with real data from the existing public
// registration view plus the registration form's saved branding.
// "Register Now" is the only entry point into the existing
// Player details → Payment flow.

import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { publicAttendeesQueryOptions } from "@/services/registration/publicAttendees.queries";
import { publicRegistrationFeeQueryOptions } from "@/services/registration/publicRegistrationFee.queries";
import { formatDirectoryAmount } from "@/lib/registration/directory";

import { PublicEventLanding } from "@/components/registration/public/PublicEventLanding";
import {
  buildTournamentLandingTarget,
  sharePublicPage,
} from "@/lib/registration/publicLandingTarget";
import type { EventRegistrationBranding } from "@/lib/events/registration-branding";
import type { PublicRegistrationView } from "@/services/registration/publicRegistration.types";

export interface RegistrationLandingProps {
  view: PublicRegistrationView;
  branding: EventRegistrationBranding;
  onRegister: () => void;
}

export function RegistrationLanding({ view, branding, onRegister }: RegistrationLandingProps) {
  const { token } = useParams({ strict: false }) as { token?: string };
  const attendeesQuery = useQuery(publicAttendeesQueryOptions(token ?? ""));
  const feeQuery = useQuery({
    ...publicRegistrationFeeQueryOptions(token ?? ""),
    enabled: !!token,
  });
  const landing = buildTournamentLandingTarget({ view, branding });
  const target = {
    ...landing,
    registration: {
      ...landing.registration,
      priceLabel: feeQuery.data
        ? formatDirectoryAmount(feeQuery.data.amount, feeQuery.data.currency)
        : landing.registration.priceLabel,
    },
    attendees: attendeesQuery.data,
  };

  return (
    <PublicEventLanding
      target={target}
      onRegister={onRegister}
      onShare={() => {
        void sharePublicPage(target.title).then((result) => {
          if (result === "copied") toast.success("Registration link copied");
        });
      }}
      onDirections={() => {
        if (target.directionsUrl) window.open(target.directionsUrl, "_blank", "noopener");
      }}
    />
  );
}
