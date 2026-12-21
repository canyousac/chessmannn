// Registration rejection pass.
//
// The mirror image of RegistrationTicket: same ticket kit, same hierarchy
// (badge → icon → heading → message → details → payment → venue), destructive
// tone. Presentation only — it receives an already-resolved
// `PublicRegistrationStatus` and an optional public-safe organizer note.

import { XCircle } from "lucide-react";

import {
  Ticket,
  TicketBadge,
  TicketBrand,
  TicketField,
  TicketFieldGrid,
  TicketSection,
} from "@/components/ticket";
import { participantPaymentStatusLabel } from "@/lib/payment";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

export interface RegistrationRejectedCardProps {
  status: PublicRegistrationStatus;
  organizerName?: string | null;
  logoUrl?: string | null;
  /** Public-safe reason recorded with the payment decision, when present. */
  note?: string | null;
}

function paymentLabel(status: PublicRegistrationStatus): string {
  if (status.paymentStatus) {
    return participantPaymentStatusLabel(status.paymentStatus, { method: status.paymentMethod });
  }
  return status.confirmation.paymentRequired ? "Not submitted" : "Not required";
}

export function RegistrationRejectedCard({
  status,
  organizerName,
  logoUrl,
  note,
}: RegistrationRejectedCardProps) {
  const reference = status.registrationNumber ?? "Not issued";
  const submitted = new Date(status.submittedAt);
  const brandName = status.tournamentName ?? organizerName ?? "Tournament";
  const trimmedNote = note?.trim() ? note.trim() : null;

  return (
    <Ticket aria-label="Registration rejected">
      <TicketSection className="flex items-center justify-between gap-3 pt-5">
        <TicketBrand logoUrl={logoUrl} name={brandName} eyebrow="Registration status" />
        <TicketBadge tone="danger">
          <XCircle aria-hidden="true" className="size-3" />
          Rejected
        </TicketBadge>
      </TicketSection>

      <TicketSection className="pt-6 text-center">
        <span className="bg-destructive/15 text-destructive mx-auto grid size-14 place-items-center rounded-full">
          <XCircle aria-hidden="true" className="size-8" />
        </span>
        <h2 className="mt-4 text-2xl font-medium tracking-tight">Registration Rejected</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Your registration could not be confirmed.
        </p>
      </TicketSection>

      <TicketSection className="pt-6 pb-7">
        <TicketFieldGrid>
          <TicketField label="Registration ID" value={reference} />
          <TicketField label="Player" value={status.playerName} align="end" truncate />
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
              <TicketBadge tone={status.paymentStatus === "rejected" ? "danger" : "neutral"}>
                {paymentLabel(status)}
              </TicketBadge>
            }
          />
        </TicketFieldGrid>

        <TicketFieldGrid className="mt-4">
          <TicketField label="Tournament" value={status.tournamentName} truncate />
        </TicketFieldGrid>

        {trimmedNote ? (
          <div className="border-destructive/30 bg-destructive/10 mt-5 rounded-lg border p-4">
            <p className="text-destructive text-xs font-medium tracking-wide uppercase">
              Reason from the organizer
            </p>
            <p className="mt-1 text-sm whitespace-pre-wrap">{trimmedNote}</p>
          </div>
        ) : null}

        <div className="bg-muted mt-5 rounded-lg border p-4">
          <p className="text-muted-foreground text-sm">
            We look forward to seeing you at another tournament.
          </p>
        </div>
      </TicketSection>
    </Ticket>
  );
}
