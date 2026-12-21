// Phase 3.1 — request schemas for the payment service.
//
// Domain rules are NOT duplicated here: the engine in `src/lib/payment` is the
// source of truth and is invoked by the server functions before any write.
// These schemas only guarantee shape and length so nothing malformed reaches it.

import { z } from "zod";

import { PAYMENT_PROVIDER_IDS } from "@/lib/payment";

export const paymentProviderSchema = z.enum(
  PAYMENT_PROVIDER_IDS as unknown as [string, ...string[]],
);

export const registrationTokenSchema = z.object({
  registrationToken: z
    .string()
    .trim()
    .min(16)
    .max(64)
    .regex(/^[a-f0-9]+$/i, "Invalid registration reference"),
});

export const gatewayCheckoutInputSchema = registrationTokenSchema.extend({
  couponCode: z.string().trim().max(64).nullable().optional(),
});

export const submitPaymentProofSchema = registrationTokenSchema.extend({
  screenshotPath: z.string().trim().min(1).max(512),
  utr: z.string().trim().max(64).nullable().optional().default(null),
  notes: z.string().trim().max(1000).nullable().optional().default(null),
});

export type SubmitPaymentProofInput = z.infer<typeof submitPaymentProofSchema>;

export const organizationPaymentMethodSchema = z.object({
  id: z.string().uuid().nullable().optional().default(null),
  organizationName: z.string().trim().min(1).max(160),
  provider: paymentProviderSchema.default("qr_upi"),
  qrImagePath: z.string().trim().max(512).nullable().optional().default(null),
  upiId: z.string().trim().max(120).nullable().optional().default(null),
  accountHolderName: z.string().trim().max(120).nullable().optional().default(null),
  instructions: z.string().trim().max(2000).nullable().optional().default(null),
  active: z.boolean().default(true),
});

export type OrganizationPaymentMethodFormInput = z.infer<typeof organizationPaymentMethodSchema>;

export const tournamentPaymentSettingsSchema = z.object({
  tournamentId: z.string().uuid(),
  provider: paymentProviderSchema.nullable().optional().default(null),
  entryFee: z.number().min(0).max(1_000_000).default(0),
  currency: z.string().trim().length(3).default("INR"),
  customInstructions: z.string().trim().max(2000).nullable().optional().default(null),
  allowFreeRegistration: z.boolean().default(true),
});

export type TournamentPaymentSettingsFormInput = z.infer<typeof tournamentPaymentSettingsSchema>;

export const tournamentIdSchema = z.object({ tournamentId: z.string().uuid() });

/** Event-level money settings live on the event's registration form. */
export const registrationFormIdSchema = z.object({ formId: z.string().uuid() });

export const eventFormPaymentSettingsSchema = z.object({
  formId: z.string().uuid(),
  provider: paymentProviderSchema.nullable().optional().default(null),
  entryFee: z.number().min(0).max(1_000_000).default(0),
  currency: z.string().trim().length(3).default("INR"),
  customInstructions: z.string().trim().max(2000).nullable().optional().default(null),
  allowFreeRegistration: z.boolean().default(false),
});

export type EventFormPaymentSettingsFormInput = z.infer<typeof eventFormPaymentSettingsSchema>;
