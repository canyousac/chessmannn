// Phase 3.1 — payment persistence helpers.
//
// Column lists and row→domain mappers, shared by the organizer and public
// paths so a schema change lands in exactly one file. No Supabase client is
// created here: callers pass the client they are authorised to use.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { OrganizationPaymentMethodConfig, TournamentPaymentSettings } from "@/lib/payment";
import type { OrganizationPaymentMethodRow, TournamentPaymentSettingsRow } from "./payment.types";

export const PAYMENT_PROOF_BUCKET = "payment-proofs";
export const PAYMENT_QR_BUCKET = "payment-qr";

export const ORGANIZATION_PAYMENT_METHOD_COLUMNS =
  "id, organization_id, organization_name, provider, method, qr_image_path, upi_id, account_holder_name, instructions, active, created_by, created_at, updated_at";

export const TOURNAMENT_PAYMENT_SETTINGS_COLUMNS =
  "id, organization_id, tournament_id, provider, entry_fee, currency, custom_instructions, allow_free_registration, created_by, created_at, updated_at";

export const REGISTRATION_PAYMENT_COLUMNS =
  "id, registration_id, organization_id, tournament_id, organization_payment_method_id, provider, method, status, amount, currency, screenshot_path, screenshot_uploaded_at, utr, notes, submitted_at, verified_by, verified_at, verification_note, created_at, updated_at";

/**
 * Cashfree Phase 1 — gateway projection. Kept separate from
 * `REGISTRATION_PAYMENT_COLUMNS` on purpose: no existing read path selects
 * these columns, so organizer and participant reads keep working whether or not
 * `20260850000000_payment_gateway_contract.sql` has been applied yet. Gateway
 * code paths (Phase 2 onwards) opt in explicitly.
 */
export const REGISTRATION_PAYMENT_GATEWAY_COLUMNS = `${REGISTRATION_PAYMENT_COLUMNS}, provider_order_id, provider_payment_id, provider_status, provider_idempotency_key, attempt_count, paid_at, failure_reason, original_amount, coupon_discount, coupon_code`;

/** Postgres `numeric` arrives as a string over PostgREST. */
export function toAmount(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function toPaymentMethodConfig(
  row: OrganizationPaymentMethodRow,
): OrganizationPaymentMethodConfig {
  return {
    organizationName: row.organization_name,
    provider: row.provider,
    method: row.method,
    qrImagePath: row.qr_image_path,
    upiId: row.upi_id,
    accountHolderName: row.account_holder_name,
    instructions: row.instructions,
    active: row.active,
  };
}

export function toTournamentPaymentSettings(
  row: TournamentPaymentSettingsRow,
): TournamentPaymentSettings {
  return {
    provider: row.provider,
    entryFee: toAmount(row.entry_fee),
    currency: row.currency,
    customInstructions: row.custom_instructions,
    allowFreeRegistration: row.allow_free_registration,
  };
}

export async function loadActivePaymentMethod(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<OrganizationPaymentMethodRow | null> {
  const { data, error } = await supabase
    .from("organization_payment_methods")
    .select(ORGANIZATION_PAYMENT_METHOD_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as OrganizationPaymentMethodRow | null) ?? null;
}

export async function loadTournamentPaymentSettings(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<TournamentPaymentSettingsRow | null> {
  const { data, error } = await supabase
    .from("tournament_payment_settings")
    .select(TOURNAMENT_PAYMENT_SETTINGS_COLUMNS)
    .eq("tournament_id", tournamentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as TournamentPaymentSettingsRow | null) ?? null;
}
