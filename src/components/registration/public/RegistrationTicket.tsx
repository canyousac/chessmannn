// Registration confirmation ticket.
//
// A presentation-only composition of the reusable ticket kit
// (src/components/ticket). It receives an already-resolved
// `PublicRegistrationStatus` — no fetching, no engine calls, no writes — and
// renders the premium pass. Optional fields (player, category, schedule,
// venue, organizer, logo) are rendered only when the caller has them, so the
// same component keeps working as the public payload grows.

import { useRef } from "react";
import { BadgeCheck, Check } from "lucide-react";

import {
  Ticket,
  TicketActions,
  TicketBadge,
  TicketBrand,
  TicketConfetti,
  TicketField,
  TicketFieldGrid,
  TicketPerforation,
  TicketQr,
  TicketSection,
  TicketVenue,
  type TicketBadgeTone,
} from "@/components/ticket";
import { participantPaymentStatusLabel } from "@/lib/payment";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

export interface RegistrationTicketProps {
  status: PublicRegistrationStatus;
  /** Public token — used for the QR target and the share link. */
  token: string;
  /** Optional enrichment; each one hides itself when absent. */
  playerName?: string | null;
  category?: string | null;
  tournamentDate?: string | null;
  reportingTime?: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueMapsUrl?: string | null;
  organizerName?: string | null;
  logoUrl?: string | null;
}

function paymentTone(status: PublicRegistrationStatus): TicketBadgeTone {
  if (status.paymentStatus === "approved") return "success";
  if (status.paymentStatus === "rejected") return "danger";
  if (status.paymentStatus) return "pending";
  return "neutral";
}

function paymentLabel(status: PublicRegistrationStatus): string {
  if (status.paymentStatus === "approved") return "Verified";
  if (status.paymentStatus)
    return participantPaymentStatusLabel(status.paymentStatus, { method: status.paymentMethod });
  return status.confirmation.paymentRequired ? "Not submitted" : "Not required";
}

function statusUrl(token: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/status/${token}`;
}

export function RegistrationTicket({
  status,
  token,
  playerName,
  category,
  tournamentDate,
  reportingTime,
  venueName,
  venueAddress,
  venueMapsUrl,
  organizerName,
  logoUrl,
}: RegistrationTicketProps) {
  const ticketRef = useRef<HTMLDivElement>(null);

  const reference = status.registrationNumber ?? "Pending";
  const submitted = new Date(status.submittedAt);
  // Logo carries the organizer; the header text names the tournament.
  const brandName = status.tournamentName ?? organizerName ?? "Tournament";
  // Props win over the payload, so future callers (entry passes, round passes)
  // can supply richer venue data without a service change.
  const venue = {
    name: venueName ?? status.venue?.name ?? null,
    address: venueAddress ?? status.venue?.address ?? null,
    mapsUrl: venueMapsUrl ?? status.venue?.mapsUrl ?? null,
  };

  return (
    <div className="space-y-5">
      <TicketConfetti seed={token} />

      <Ticket ref={ticketRef} aria-label="Registration ticket">
        {/* Head */}
        <TicketSection className="flex items-center justify-between gap-3 pt-5">
          <TicketBrand logoUrl={logoUrl} name={brandName} eyebrow="Tournament pass" />
          <TicketBadge tone="success">
            <Check aria-hidden="true" className="size-3" />
            Confirmed
          </TicketBadge>
        </TicketSection>

        <TicketSection className="pt-6 text-center">
          <span className="bg-success/15 text-success mx-auto grid size-14 place-items-center rounded-full">
            <BadgeCheck aria-hidden="true" className="size-8" />
          </span>
          <h2 className="mt-4 text-2xl font-medium tracking-tight">Registration Confirmed</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Your registration has been confirmed successfully.
          </p>
        </TicketSection>

        <TicketSection className="pt-6">
          <TicketFieldGrid>
            <TicketField label="Registration ID" value={reference} />
            <TicketField
              label="Player"
              value={playerName ?? status.playerName}
              align="end"
              truncate
            />
          </TicketFieldGrid>

          <TicketFieldGrid className="mt-4">
            <TicketField
              label="Registered"
              value={submitted.toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            />
            <TicketField
              label="Payment"
              align="end"
              value={
                <TicketBadge tone={paymentTone(status)}>
                  {status.paymentStatus === "approved" ? (
                    <Check aria-hidden="true" className="size-3" />
                  ) : null}
                  {paymentLabel(status)}
                </TicketBadge>
              }
            />
          </TicketFieldGrid>

          {category || tournamentDate || reportingTime ? (
            <TicketFieldGrid className="mt-4">
              <TicketField label="Category" value={category} truncate />
              <TicketField label="Tournament date" value={tournamentDate} align="end" truncate />
              <TicketField label="Reporting time" value={reportingTime} truncate />
            </TicketFieldGrid>
          ) : null}

          {venue.name ? (
            <TicketVenue
              className="mt-5"
              name={venue.name}
              address={venue.address}
              mapsUrl={venue.mapsUrl}
            />
          ) : null}
        </TicketSection>

        <TicketPerforation className="mt-6" />

        {/* Stub */}
        <TicketSection className="pb-7">
          <TicketQr value={statusUrl(token)} caption={reference} />
          <p className="text-muted-foreground mt-4 text-center text-xs">
            Show this pass at the venue. Scan the QR to open your live registration status.
          </p>
        </TicketSection>
      </Ticket>

      <TicketActions
        targetRef={ticketRef}
        fileName={`ticket-${reference}`}
        shareUrl={statusUrl(token)}
        shareTitle={`${status.tournamentName ?? "Tournament"} — registration ${reference}`}
      />
    </div>
  );
}
