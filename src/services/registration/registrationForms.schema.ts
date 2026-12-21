// Phase 2.3 — request schemas for the registration form builder service.
//
// Field-level rules are NOT duplicated here: the engine
// (`normalizeFields` / `buildRegistrationSchema`) is the source of truth and is
// invoked by the server functions before any write.

import { z } from "zod";

export const registrationFieldTypeSchema = z.enum([
  "text",
  "player_federation_ids",
  "textarea",
  "email",
  "phone",
  "number",
  "date",
  "select",
  "multiselect",
  "radio",
  "checkbox",
  "boolean",
  "rating",
  "federation",
  "club",
  "file",
  "section_header",
]);

/** Timestamps arrive either as UTC "Z" strings or with a "+00:00" offset (PostgREST). */
const isoTimestamp = z
  .string()
  .datetime({ offset: true })
  .nullable()
  .default(null)
  .transform((value) => (value === null ? null : new Date(value).toISOString()));

export const formSettingsSchema = z
  .object({
    name: z.string().trim().min(1, "Form name is required").max(160),
    description: z.string().trim().max(1000).nullable().default(null),
    opens_at: isoTimestamp,
    closes_at: isoTimestamp,
    capacity: z.number().int().positive().max(100_000).nullable().default(null),
    waitlist_enabled: z.boolean().default(true),
    approval_mode: z.enum(["manual", "auto", "on_payment"]).default("manual"),
    duplicate_policy: z.enum(["block", "warn", "allow"]).default("warn"),
    confirmation_message: z.string().trim().max(2000).nullable().default(null),
    coupon_enabled: z.boolean().default(false),
    coupon_code: z.string().trim().max(64).nullable().default(null),
    coupon_discount: z.number().finite().min(0).max(1_000_000).nullable().default(null),
  })
  .superRefine((settings, context) => {
    if (!settings.coupon_enabled) return;
    if (!settings.coupon_code?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["coupon_code"],
        message: "Coupon code is required",
      });
    }
    if (settings.coupon_discount === null || settings.coupon_discount <= 0) {
      context.addIssue({
        code: "custom",
        path: ["coupon_discount"],
        message: "Discount must be greater than zero",
      });
    }
  });

export type FormSettingsInput = z.infer<typeof formSettingsSchema>;

const couponConfigurationSchema = z
  .object({
    coupon_enabled: z.boolean(),
    coupon_code: z.string().trim().max(64).nullable(),
    coupon_discount: z.number().finite().min(0).max(1_000_000).nullable(),
  })
  .superRefine((settings, context) => {
    if (!settings.coupon_enabled) return;
    if (!settings.coupon_code?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["coupon_code"],
        message: "Coupon code is required",
      });
    }
    if (settings.coupon_discount === null || settings.coupon_discount <= 0) {
      context.addIssue({
        code: "custom",
        path: ["coupon_discount"],
        message: "Discount must be greater than zero",
      });
    }
  });

export type CouponConfigurationInput = z.input<typeof couponConfigurationSchema>;

/** Validates the organizer's coupon config against the saved entry fee. */
export function validateCouponConfiguration(
  configuration: CouponConfigurationInput,
  entryFee: number,
): string | null {
  if (!configuration.coupon_enabled) return null;
  const parsed = couponConfigurationSchema.safeParse(configuration);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Coupon configuration is invalid";
  if (!Number.isFinite(entryFee) || entryFee <= 0) {
    return "A paid entry fee is required to enable a coupon";
  }
  const discount = parsed.data.coupon_discount;
  if (discount === null) return "Discount must be greater than zero";
  if (discount >= entryFee) return "Discount must be less than the entry fee";
  return null;
}

export const builderFieldSchema = z.object({
  key: z.string().min(1).max(63),
  label: z.string().trim().min(1).max(200),
  type: registrationFieldTypeSchema,
  required: z.boolean(),
  system: z.boolean().default(false),
  helpText: z.string().trim().max(500).nullable().default(null),
  config: z.record(z.string(), z.unknown()).default({}),
});

/** Event-only tournament selection configuration (ignored for tournament forms). */
export const tournamentSelectionSchema = z.object({
  mode: z.enum(["single", "multiple", "none"]).default("multiple"),
  tournamentIds: z.array(z.string().uuid()).max(50).default([]),
  minSelections: z.number().int().positive().max(50).default(1),
  maxSelections: z.number().int().positive().max(50).nullable().default(null),
});

/** A registration form targets exactly one of: a tournament, or an event. */
export const formTargetSchema = z
  .object({
    tournament_id: z.string().uuid().optional(),
    event_id: z.string().uuid().optional(),
  })
  .refine((value) => Boolean(value.tournament_id) !== Boolean(value.event_id), {
    message: "A registration form targets either one tournament or one event.",
  });

export const saveFormSchema = z
  .object({
    /** Addresses one specific form; without it the target's first form is used. */
    form_id: z.string().uuid().optional(),
    tournament_id: z.string().uuid().optional(),
    event_id: z.string().uuid().optional(),
    settings: formSettingsSchema,
    fields: z.array(builderFieldSchema).max(200),
    tournament_selection: tournamentSelectionSchema.optional(),
  })
  .refine((value) => Boolean(value.tournament_id) !== Boolean(value.event_id), {
    message: "A registration form targets either one tournament or one event.",
  });

export const publishFormSchema = saveFormSchema;

export const formIdSchema = z.object({ form_id: z.string().uuid() });

/**
 * Permanent cascade deletion carries the exact word the organizer typed in the
 * destructive confirmation; the server validates it and never trusts the UI.
 */
export const formPermanentDeleteSchema = z.object({
  form_id: z.string().uuid(),
  confirmation: z.string(),
});

export const tournamentIdSchema = z.object({ tournament_id: z.string().uuid() });

export function assertWindowOrder(settings: FormSettingsInput): void {
  if (settings.opens_at && settings.closes_at && settings.closes_at <= settings.opens_at) {
    throw new Error("Registration close time must be after the open time");
  }
}
