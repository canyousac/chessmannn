// Phase 3.1 — organizer payment configuration (ADR-0028 §4).
//
// Everything domain-shaped is delegated to the engine:
//   provider availability → assertPaymentProviderAvailable
//   configuration rules   → validateOrganizationPaymentMethod
//   money rules           → validateTournamentPaymentSettings
// This module only moves data between the engine and RLS-scoped tables.
//
// Phase 3.1 ships no organizer verification UI; these functions exist so the
// configuration surface in Phase 3.2 has nothing left to invent.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import {
  validateOrganizationPaymentMethod,
  validateTournamentPaymentSettings,
  type PaymentProviderId,
  type PaymentProviderSelectionContext,
} from "@/lib/payment";
import {
  eventFormPaymentSettingsSchema,
  organizationPaymentMethodSchema,
  registrationFormIdSchema,
  tournamentIdSchema,
  tournamentPaymentSettingsSchema,
} from "./payment.schema";
import {
  ORGANIZATION_PAYMENT_METHOD_COLUMNS,
  TOURNAMENT_PAYMENT_SETTINGS_COLUMNS,
  loadActivePaymentMethod,
  loadTournamentPaymentSettings,
  toAmount,
} from "./payment.repo";
import type { OrganizationPaymentMethodRow, TournamentPaymentSettingsRow } from "./payment.types";

/** The active payment configuration for the caller's organization, if any. */
export const getOrganizationPaymentMethod = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OrganizationPaymentMethodRow | null> => {
    const org = await getCurrentOrganization(context);
    return loadActivePaymentMethod(context.supabase, org.id);
  });

/**
 * Creates or replaces the organization payment configuration. Only one
 * configuration may be active (enforced by a partial unique index), so an
 * update deactivates the previous row rather than colliding with it.
 */
export const saveOrganizationPaymentMethod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => organizationPaymentMethodSchema.parse(data))
  .handler(async ({ context, data }): Promise<OrganizationPaymentMethodRow> => {
    const org = await getCurrentOrganization(context);
    const config = validateOrganizationPaymentMethod({
      organizationName: data.organizationName,
      provider: data.provider,
      qrImagePath: data.qrImagePath,
      upiId: data.upiId,
      accountHolderName: data.accountHolderName,
      instructions: data.instructions,
      active: data.active,
    });

    const patch = {
      organization_id: org.id,
      organization_name: config.organizationName,
      provider: config.provider,
      method: config.method,
      qr_image_path: config.qrImagePath,
      upi_id: config.upiId,
      account_holder_name: config.accountHolderName,
      instructions: config.instructions,
      active: config.active,
    };

    if (data.id) {
      const { data: updated, error } = await context.supabase
        .from("organization_payment_methods")
        .update(patch)
        .eq("id", data.id)
        .eq("organization_id", org.id)
        .select(ORGANIZATION_PAYMENT_METHOD_COLUMNS)
        .single();
      if (error) throw new Error(error.message);
      return updated as OrganizationPaymentMethodRow;
    }

    if (config.active) {
      // Keep the single-active invariant satisfiable before inserting.
      const { error: deactivateError } = await context.supabase
        .from("organization_payment_methods")
        .update({ active: false })
        .eq("organization_id", org.id)
        .eq("active", true);
      if (deactivateError) throw new Error(deactivateError.message);
    }

    const { data: inserted, error } = await context.supabase
      .from("organization_payment_methods")
      .insert({ ...patch, created_by: context.userId })
      .select(ORGANIZATION_PAYMENT_METHOD_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return inserted as OrganizationPaymentMethodRow;
  });

/** Payment settings for one tournament, or null when none were configured. */
export const getTournamentPaymentSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ context, data }): Promise<TournamentPaymentSettingsRow | null> =>
    loadTournamentPaymentSettings(context.supabase, data.tournamentId),
  );

/**
 * Creates or updates the per-tournament money settings. `entry_fee = 0` means
 * free entry and the public flow skips the payment step entirely.
 */
export const saveTournamentPaymentSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentPaymentSettingsSchema.parse(data))
  .handler(async ({ context, data }): Promise<TournamentPaymentSettingsRow> => {
    const org = await getCurrentOrganization(context);
    const { resolveProviderSelectionContext } =
      await import("@/services/payment/providerSelection.server");
    const settings = validateTournamentPaymentSettings(
      {
        provider: data.provider,
        entryFee: data.entryFee,
        currency: data.currency,
        customInstructions: data.customInstructions,
        allowFreeRegistration: data.allowFreeRegistration,
      },
      resolveProviderSelectionContext(),
    );

    const patch = {
      organization_id: org.id,
      tournament_id: data.tournamentId,
      provider: settings.provider,
      entry_fee: settings.entryFee,
      currency: settings.currency,
      custom_instructions: settings.customInstructions,
      allow_free_registration: settings.allowFreeRegistration,
    };

    const existing = await loadTournamentPaymentSettings(context.supabase, data.tournamentId);
    if (existing) {
      const { data: updated, error } = await context.supabase
        .from("tournament_payment_settings")
        .update(patch)
        .eq("id", existing.id)
        .select(TOURNAMENT_PAYMENT_SETTINGS_COLUMNS)
        .single();
      if (error) throw new Error(error.message);
      return updated as TournamentPaymentSettingsRow;
    }

    const { data: inserted, error } = await context.supabase
      .from("tournament_payment_settings")
      .insert({ ...patch, created_by: context.userId })
      .select(TOURNAMENT_PAYMENT_SETTINGS_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return inserted as TournamentPaymentSettingsRow;
  });

/**
 * Phase 5 — which providers the organizer UI may offer. The registry stays the
 * production authority (`cashfree.available === false`); this only reports the
 * server-resolved Sandbox checkout gate so the client never guesses.
 */
export const getPaymentProviderSelection = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<PaymentProviderSelectionContext> => {
    const { resolveProviderSelectionContext } =
      await import("@/services/payment/providerSelection.server");
    return resolveProviderSelectionContext();
  });

// ---------------------------------------------------------------------------
// Event-level entry fee.
//
// An event registration form charges ONE fee for the event, whatever the
// number of tournaments it has (including none) and whatever the participant
// selects. The columns live on `registration_forms`; the public payment path
// resolves them through resolve_registration_payment_settings in SQL, so the
// amount a registrant is shown can never be set by the browser.
// ---------------------------------------------------------------------------

export interface EventFormPaymentSettingsRow {
  id: string;
  provider: PaymentProviderId | null;
  entry_fee: number;
  currency: string;
  custom_instructions: string | null;
  allow_free_registration: boolean;
}

const EVENT_FORM_PAYMENT_COLUMNS =
  "id, payment_provider, payment_entry_fee, payment_currency, payment_instructions, payment_allow_free_registration";

interface RawEventFormPaymentRow {
  id: string;
  payment_provider: PaymentProviderId | null;
  payment_entry_fee: string | number | null;
  payment_currency: string | null;
  payment_instructions: string | null;
  payment_allow_free_registration: boolean | null;
}

function toEventFormSettings(row: RawEventFormPaymentRow): EventFormPaymentSettingsRow {
  return {
    id: row.id,
    provider: row.payment_provider,
    entry_fee: toAmount(row.payment_entry_fee),
    currency: row.payment_currency ?? "INR",
    custom_instructions: row.payment_instructions,
    allow_free_registration: row.payment_allow_free_registration ?? false,
  };
}

export const getEventFormPaymentSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => registrationFormIdSchema.parse(data))
  .handler(async ({ context, data }): Promise<EventFormPaymentSettingsRow | null> => {
    const { data: row, error } = await context.supabase
      .from("registration_forms")
      .select(EVENT_FORM_PAYMENT_COLUMNS)
      .eq("id", data.formId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return row ? toEventFormSettings(row as unknown as RawEventFormPaymentRow) : null;
  });

export const saveEventFormPaymentSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventFormPaymentSettingsSchema.parse(data))
  .handler(async ({ context, data }): Promise<EventFormPaymentSettingsRow> => {
    const org = await getCurrentOrganization(context);
    const { resolveProviderSelectionContext } =
      await import("@/services/payment/providerSelection.server");
    // Same engine as the per-tournament fee: one set of money rules.
    const settings = validateTournamentPaymentSettings(
      {
        provider: data.provider,
        entryFee: data.entryFee,
        currency: data.currency,
        customInstructions: data.customInstructions,
        allowFreeRegistration: data.allowFreeRegistration,
      },
      resolveProviderSelectionContext(),
    );

    const { data: updated, error } = await context.supabase
      .from("registration_forms")
      .update({
        payment_provider: settings.provider,
        payment_entry_fee: settings.entryFee,
        payment_currency: settings.currency,
        payment_instructions: settings.customInstructions,
        payment_allow_free_registration: settings.allowFreeRegistration,
      })
      .eq("id", data.formId)
      .eq("organization_id", org.id)
      .select(EVENT_FORM_PAYMENT_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return toEventFormSettings(updated as unknown as RawEventFormPaymentRow);
  });
