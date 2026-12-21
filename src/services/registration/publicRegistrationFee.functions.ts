// The authoritative entry fee for a PUBLIC registration form token.
//
// WHY THIS EXISTS
//   The one-page checkout summary used to read `registration_forms.entry_fee`,
//   which is a free-text *display* label an organizer may never have filled in.
//   The amount that is actually charged lives in
//   `public.tournament_payment_settings` (or, for an event form, in the form's
//   own `payment_entry_fee`) — the very rows the payment step resolves through
//   `public_payment_context`. When the two disagreed the summary showed "Free"
//   while the payment screen (correctly) asked for the real fee.
//
//   This function resolves the SAME source of truth as the payment step, so the
//   summary and the gateway can no longer drift.
//
// SECURITY
//   `tournament_payment_settings` is deliberately not readable by `anon`, so the
//   read happens server-side with the privileged client and returns ONLY the
//   amount and currency for a published form token. No PII, no credentials and
//   no other column ever leaves this handler, and the amount finally charged is
//   still re-resolved server-side when the payment intent is created.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const tokenSchema = z.object({ token: z.string().min(8).max(200) });

interface ResolvedRegistrationFee {
  amount: number;
  currency: string;
}

export interface PublicRegistrationFee extends ResolvedRegistrationFee {
  couponEnabled: boolean;
}

function toFee(
  amount: string | number | null | undefined,
  currency: string | null | undefined,
): ResolvedRegistrationFee | null {
  const value = amount === null || amount === undefined ? 0 : Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  return { amount: value, currency: currency ?? "INR" };
}

export const getPublicRegistrationFee = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => tokenSchema.parse(data))
  .handler(async ({ data }): Promise<PublicRegistrationFee | null> => {
    const { getServiceRoleKey, getSupabaseAdmin } =
      await import("@/integrations/supabase/client.server");
    if (!getServiceRoleKey()) return null;
    const supabase = getSupabaseAdmin();

    const { data: formRow, error: formError } = await supabase
      .from("registration_forms")
      .select(
        "status, tournament_id, event_id, payment_entry_fee, payment_currency, coupon_enabled",
      )
      .eq("public_token", data.token)
      .maybeSingle();
    if (formError || !formRow) return null;

    const form = formRow as unknown as {
      status: string;
      tournament_id: string | null;
      event_id: string | null;
      payment_entry_fee?: string | number | null;
      payment_currency?: string | null;
      coupon_enabled?: boolean;
    };
    // A draft form is not public, so it has no public price either.
    if (form.status === "draft") return null;

    // Event-level form: the form itself owns the single event fee.
    const couponEnabled = form.coupon_enabled === true;
    if (form.tournament_id === null) {
      const fee = toFee(form.payment_entry_fee, form.payment_currency);
      return fee ? { ...fee, couponEnabled } : null;
    }

    const { data: settingsRow, error: settingsError } = await supabase
      .from("tournament_payment_settings")
      .select("entry_fee, currency")
      .eq("tournament_id", form.tournament_id)
      .maybeSingle();
    if (settingsError || !settingsRow) return null;

    const settings = settingsRow as unknown as {
      entry_fee?: string | number | null;
      currency?: string | null;
    };
    const fee = toFee(settings.entry_fee, settings.currency);
    return fee ? { ...fee, couponEnabled } : null;
  });
