import { getPublicPaymentContext } from "@/services/payment/publicPayment.functions";
import type { PublicPaymentContext } from "@/services/payment/payment.types";
import {
  getPublicRegistrationStatus,
  type PublicRegistrationStatus,
} from "@/services/registration/registrationConfirmation.functions";

export interface PublicStatusPageData {
  status: PublicRegistrationStatus | null;
  paymentContext: PublicPaymentContext | null;
}

export async function loadPublicStatusPageData(token: string): Promise<PublicStatusPageData> {
  const status = await getPublicRegistrationStatus({ data: { token } });
  if (!status) return { status: null, paymentContext: null };

  const paymentContext = await getPublicPaymentContext({
    data: { registrationToken: status.paymentToken },
  });

  return { status, paymentContext };
}
