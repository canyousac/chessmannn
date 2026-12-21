// When a registrant may correct their own submitted details from the
// "Complete your payment" screen. Pure, shared by the server guard and the UI.
//
// Editing is allowed only while nothing has been decided or paid: the
// registration is still open and no payment is settled or awaiting the
// organizer's manual review.

const EDITABLE_REGISTRATION = new Set(["pending", "payment_pending", "waitlisted"]);
const LOCKING_PAYMENT = new Set(["approved", "pending_verification"]);

export interface ParticipantEditInput {
  registrationStatus: string;
  paymentStatus: string | null;
}

export function canEditParticipantDetails(input: ParticipantEditInput): boolean {
  if (!EDITABLE_REGISTRATION.has(input.registrationStatus)) return false;
  if (input.paymentStatus && LOCKING_PAYMENT.has(input.paymentStatus)) return false;
  return true;
}
