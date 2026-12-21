// Which registration owns the payment shown on a public status page.
//
// A tournament entry belonging to an event registration has no payment row of
// its own — the event fee is charged once, on the parent. Its status page must
// read the payment requirement/state (and start checkout) through the parent's
// token, never treat "no own payment record" as "payment not required".

import type { PaymentMethod, PaymentStatus } from "@/lib/payment/types";

export interface PaymentOwnerFacts {
  token: string;
  registerPath: string | null;
  paymentStatus: PaymentStatus | null;
  paymentMethod: PaymentMethod | null;
}

export interface PaymentOwner extends PaymentOwnerFacts {
  /** True when the payment belongs to a parent event registration. */
  inherited: boolean;
}

export function resolvePaymentOwner(
  self: PaymentOwnerFacts,
  parent: PaymentOwnerFacts | null,
): PaymentOwner {
  if (parent && parent.token !== self.token) return { ...parent, inherited: true };
  return { ...self, inherited: false };
}
