import { createServerFn } from "@tanstack/react-start";
import { getRequestIP } from "@tanstack/react-start/server";
import { z } from "zod";

import { SlidingWindowRateLimiter } from "@/lib/registration/rate-limit";
import {
  calculateRegistrationCoupon,
  INVALID_REGISTRATION_COUPON_MESSAGE,
  type RegistrationCouponApplication,
} from "./registrationCoupon";

const couponInputSchema = z.object({
  token: z.string().trim().min(8).max(200),
  code: z.string().trim().max(64),
});

const couponAttemptLimiter = new SlidingWindowRateLimiter({ limit: 8, windowMs: 10 * 60_000 });
const UNAVAILABLE_MESSAGE = "Coupon validation is temporarily unavailable. Please try again.";
const RATE_LIMIT_MESSAGE = "Too many coupon checks. Please wait a little before trying again.";

type CouponFormRow = {
  status: string;
  tournament_id: string | null;
  event_id: string | null;
  payment_entry_fee: number | string | null;
  payment_currency: string | null;
  coupon_enabled: boolean;
  coupon_code: string | null;
  coupon_discount: number | string | null;
};

type ResolvedFee = { amount: number; currency: string };

type SupabaseAdmin = import("@supabase/supabase-js").SupabaseClient;

function isPositiveAmount(value: number | string | null | undefined): number {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

async function resolveEntryFee(
  supabase: SupabaseAdmin,
  form: CouponFormRow,
): Promise<ResolvedFee | null> {
  if (form.tournament_id) {
    const { data, error } = await supabase
      .from("tournament_payment_settings")
      .select("entry_fee, currency")
      .eq("tournament_id", form.tournament_id)
      .maybeSingle();
    if (error) throw new Error(UNAVAILABLE_MESSAGE);
    if (!data) return null;
    return {
      amount: isPositiveAmount(data.entry_fee),
      currency: data.currency ?? "INR",
    };
  }

  if (!form.event_id) return null;
  const eventFee = isPositiveAmount(form.payment_entry_fee);
  if (eventFee <= 0) return null;
  return { amount: eventFee, currency: form.payment_currency ?? "INR" };
}

export const validatePublicRegistrationCoupon = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => couponInputSchema.parse(data))
  .handler(async ({ data }): Promise<RegistrationCouponApplication> => {
    let ip = "unknown";
    try {
      ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    } catch {
      ip = "unknown";
    }
    if (!couponAttemptLimiter.check(`${data.token}:${ip}`).allowed) {
      throw new Error(RATE_LIMIT_MESSAGE);
    }

    const { getServiceRoleKey, getSupabaseAdmin } =
      await import("@/integrations/supabase/client.server");
    if (!getServiceRoleKey()) throw new Error(UNAVAILABLE_MESSAGE);

    const supabase = getSupabaseAdmin();
    const { data: formRow, error } = await supabase
      .from("registration_forms")
      .select(
        "status, tournament_id, event_id, payment_entry_fee, payment_currency, coupon_enabled, coupon_code, coupon_discount",
      )
      .eq("public_token", data.token)
      .maybeSingle();
    if (error) throw new Error(UNAVAILABLE_MESSAGE);

    const form = formRow as unknown as CouponFormRow | null;
    if (!form || form.status !== "published" || form.coupon_enabled !== true) {
      throw new Error(INVALID_REGISTRATION_COUPON_MESSAGE);
    }

    const fee = await resolveEntryFee(supabase, form);
    if (!fee) throw new Error(INVALID_REGISTRATION_COUPON_MESSAGE);

    const application = calculateRegistrationCoupon({
      enteredCode: data.code,
      configuration: form,
      entryFee: fee.amount,
      currency: fee.currency,
    });
    if (!application) throw new Error(INVALID_REGISTRATION_COUPON_MESSAGE);
    return application;
  });
