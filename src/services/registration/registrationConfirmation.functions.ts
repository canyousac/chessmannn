// Phase 4 — registration confirmation read/write path (ADR-0031).
//
// This service composes; it does not own. It reads the registration fact, the
// payment fact and the form settings, hands them to the pure engine
// (`resolveConfirmation`), and returns the verdict. The write path is one
// plpgsql call that delegates enrolment to `registration_apply_approval`, the
// same transaction the Phase 2 inbox uses.
//
// Nothing derived here is persisted: `state`, `nextAction` and
// `readinessScore` are recomputed on every read.

import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publishRegistrationConfirmed } from "@/lib/notifications/publishers";
import { resolveRegistrationNotificationContext } from "./notificationContext.server";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCapacity, type CapacityResult } from "@/lib/registration/capacity";
import { resolveConfirmation, type ConfirmationResult } from "@/lib/registration/confirmation";
import type { PaymentMethod, PaymentStatus } from "@/lib/payment/types";
import { resolvePaymentOwner } from "@/lib/registration/paymentOwner";

import {
  confirmationStateSchema,
  confirmRegistrationSchema,
  publicRegistrationStatusSchema,
} from "./registrationConfirmation.schema";
import type { RegistrationApprovalMode, RegistrationStatus } from "./registration.types";

const RPC_ERRORS: Readonly<Record<string, string>> = {
  REGISTRATION_NOT_FOUND: "This registration is no longer available.",
  REGISTRATION_TRANSITION_INVALID: "This registration cannot be confirmed from its current status.",
  CONFIRMATION_NOT_APPLICABLE: "This form does not use payment-gated confirmation.",
  CONFIRMATION_PAYMENT_NOT_VERIFIED:
    "The payment must be verified before this registration can be confirmed.",
};

function rpcError(message: string): Error {
  for (const code of Object.keys(RPC_ERRORS)) {
    if (message.includes(code)) return new Error(RPC_ERRORS[code]!);
  }
  return new Error(message);
}

export interface ConfirmationStateResult {
  registrationId: string;
  status: RegistrationStatus;
  registrationNumber: string | null;
  paymentStatus: PaymentStatus | null;
  confirmation: ConfirmationResult;
}

/**
 * The confirmation verdict for one registration. Every value is derived on
 * read from facts the owning modules published.
 */
export const getConfirmationState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => confirmationStateSchema.parse(data))
  .handler(async ({ data, context }): Promise<ConfirmationStateResult> => {
    const { data: row, error } = await context.supabase
      .from("registrations")
      .select(
        "id, form_id, tournament_id, status, registration_number, duplicate_score, duplicate_confidence",
      )
      .eq("id", data.registration_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error(RPC_ERRORS["REGISTRATION_NOT_FOUND"]!);

    const registration = row as unknown as {
      id: string;
      form_id: string;
      tournament_id: string | null;
      status: RegistrationStatus;
      registration_number: string | null;
      duplicate_score: number | null;
    };

    const [formResult, paymentResult] = await Promise.all([
      context.supabase
        .from("registration_forms")
        .select("approval_mode, capacity, waitlist_enabled")
        .eq("id", registration.form_id)
        .maybeSingle(),
      context.supabase
        .from("registration_payments")
        .select("status, screenshot_path")
        .eq("registration_id", registration.id)
        .maybeSingle(),
    ]);
    if (formResult.error) throw new Error(formResult.error.message);
    if (paymentResult.error) throw new Error(paymentResult.error.message);

    const form = (formResult.data ?? null) as {
      approval_mode: RegistrationApprovalMode;
      capacity: number | null;
      waitlist_enabled: boolean | null;
    } | null;
    const payment = (paymentResult.data ?? null) as {
      status: PaymentStatus;
      screenshot_path: string | null;
    } | null;

    // Capacity is the registration module's own aggregate, not a recount here.
    let capacity: CapacityResult | null = null;
    if (registration.tournament_id !== null) {
      const { data: stats, error: statsError } = await context.supabase.rpc(
        "organizer_registration_stats",
        { _tournament_id: registration.tournament_id },
      );
      if (statsError) throw new Error(statsError.message);
      const payload = (stats ?? null) as {
        capacity: number | null;
        waitlist_enabled: boolean | null;
        counts: { pending: number; approved: number; waitlisted: number };
      } | null;
      if (payload) {
        capacity = resolveCapacity({
          capacity: payload.capacity,
          approved: payload.counts.approved,
          pending: payload.counts.pending,
          waitlisted: payload.counts.waitlisted,
          waitlistEnabled: payload.waitlist_enabled ?? true,
        });
      }
    }

    const confirmation = resolveConfirmation({
      registration: {
        status: registration.status,
        registrationNumber: registration.registration_number,
        duplicateUnresolved: (registration.duplicate_score ?? 0) > 0,
      },
      payment: payment
        ? { status: payment.status, hasProof: payment.screenshot_path !== null }
        : null,
      form: { approvalMode: form?.approval_mode ?? "manual" },
      capacity,
    });

    return {
      registrationId: registration.id,
      status: registration.status,
      registrationNumber: registration.registration_number,
      paymentStatus: payment?.status ?? null,
      confirmation,
    };
  });

/**
 * Phase 5.2 — publishes `registration.confirmed` after the confirmation
 * transaction committed. Read-only context lookup, fully best-effort: nothing
 * here can fail the confirmation.
 */
async function publishConfirmedNotification(
  supabase: SupabaseClient,
  registrationId: string,
  registrationNumber: string | null,
): Promise<void> {
  try {
    const context = await resolveRegistrationNotificationContext(supabase, registrationId);
    if (!context) return;
    await publishRegistrationConfirmed({
      organizationId: context.organizationId,
      organizationName: context.organizationName,
      tournamentId: context.tournamentId,
      tournamentName: context.tournamentName,
      registrationId,
      registrationNumber: registrationNumber ?? context.registrationNumber,
      confirmedAt: new Date().toISOString(),
      fullName: context.fullName,
      email: context.email,
      phone: context.phone,
      trackingUrl: context.trackingUrl,
      eventDate: context.eventDate,
      eventTime: context.eventTime,
      venue: context.venue,
      socialPreviewImageUrl: context.socialPreviewImageUrl,
      confirmedBy: "organizer",
    });
  } catch (cause) {
    console.error("[notifications] registration.confirmed wiring failed", cause);
  }
}

export interface ConfirmRegistrationResult {
  registrationId: string;
  fromStatus: RegistrationStatus;
  toStatus: RegistrationStatus;
  registrationNumber: string;
}

/**
 * The explicit organizer confirmation. Payment approval only makes an entry
 * eligible; a human still presses Confirm. The registration number is generated
 * inside the same transaction, immediately before player creation and
 * tournament enrolment.
 */
export const confirmRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => confirmRegistrationSchema.parse(data))
  .handler(async ({ data, context }): Promise<ConfirmRegistrationResult> => {
    const { data: payload, error } = await context.supabase.rpc("organizer_confirm_registration", {
      _registration_id: data.registration_id,
      _note: data.note,
    });
    if (error) throw rpcError(error.message);
    const result = (payload ?? {}) as {
      registration_id?: string;
      from_status?: RegistrationStatus;
      to_status?: RegistrationStatus;
      registration_number?: string;
    };

    const registrationId = result.registration_id ?? data.registration_id;
    // Phase 5.2 — notification side-effect only; failures never surface here.
    await publishConfirmedNotification(
      context.supabase,
      registrationId,
      result.registration_number ?? null,
    );

    return {
      registrationId,
      fromStatus: result.from_status ?? "payment_pending",
      toStatus: result.to_status ?? "approved",
      registrationNumber: result.registration_number ?? "",
    };
  });

export interface PublicRegistrationStatus {
  status: RegistrationStatus;
  /** The form's approval mode — drives the "organizer confirmation" step. */
  approvalMode: RegistrationApprovalMode;
  registrationNumber: string | null;
  tournamentName: string | null;
  /** Parent event name, when the registration belongs to an event. */
  eventName: string | null;
  /**
   * Resolved schedule (section dates first, else the event's), with the same
   * start time the public landing page shows. Null when no date is set.
   */
  schedule: { startDate: string; endDate: string | null; startTime: string | null } | null;
  /** Registrant's own name — the token is unguessable and owned by them. */
  playerName: string | null;
  /** Same saved avatar shown in the organizer's Players list. */
  playerAvatarSlug?: string | null;
  /** Organizer brand: name plus the uploaded academy/club logo, when set. */
  organization: { name: string; logoUrl: string | null } | null;
  /** Resolved venue: section override, else the parent event, else the form. */
  venue: { name: string; address: string | null; mapsUrl: string | null } | null;
  /** The registration's own public form path, for "Register another player". */
  registerPath: string | null;
  submittedAt: string;
  paymentStatus: PaymentStatus | null;
  /**
   * Phase 6.3 P1 #1 — the method behind the payment (`gateway` for Cashfree,
   * `upi_qr`/`bank_transfer`/… for manual). Drives participant-facing wording
   * only; null for older payloads and for registrations without a payment.
   */
  paymentMethod: PaymentMethod | null;
  /** Organizer's optional Community WhatsApp link, from the saved branding. */
  communityWhatsappUrl: string | null;
  /**
   * Token of the registration that owns the payment. For a tournament entry
   * of an event registration this is the parent's token (the fee is charged
   * once, on the parent); otherwise the registration's own token.
   */
  paymentToken: string;
  /** Public form path of the payment owner, for "Complete payment". */
  paymentRegisterPath: string | null;
  /** True when payment facts above are inherited from the parent registration. */
  paymentInherited: boolean;
  confirmation: ConfirmationResult;
}

/**
 * Registrant-facing status, keyed by the unguessable public token. No PII, no
 * bearer token — safe for a public route and for SSR.
 */
export const getPublicRegistrationStatus = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => publicRegistrationStatusSchema.parse(data))
  .handler(async ({ data }): Promise<PublicRegistrationStatus | null> => {
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
    const url = process.env["SUPABASE_URL"]!;
    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const headers = new Headers(init?.headers);
          if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) {
            headers.delete("Authorization");
          }
          headers.set("apikey", key);
          return fetch(input, { ...init, headers });
        },
      },
    });

    const { data: payload, error } = await supabase.rpc("public_registration_status", {
      _token: data.token,
    });
    if (error) throw new Error(error.message);
    if (!payload) return null;

    const raw = payload as {
      status: RegistrationStatus;
      approval_mode: RegistrationApprovalMode;
      registration_number: string | null;
      tournament_name: string | null;
      event_name?: string | null;
      schedule?: {
        start_date: string;
        end_date?: string | null;
        start_time?: string | null;
      } | null;
      player_name?: string | null;
      organization?: { name: string; logo_url: string | null } | null;
      venue?: { name: string; address: string | null; maps_url: string | null } | null;
      register_path?: string | null;
      submitted_at: string;
      payment: {
        status: PaymentStatus;
        has_proof: boolean;
        method?: PaymentMethod | null;
        provider?: string | null;
      } | null;
    };

    // Resolve the payment owner. A child tournament entry inherits the parent
    // event registration's payment; its own "no payment row" is expected.
    type RawPayment = typeof raw.payment;
    let parentFacts: {
      token: string;
      registerPath: string | null;
      payment: RawPayment;
    } | null = null;
    const owner = await supabase.rpc("public_registration_payment_token", { _token: data.token });
    const ownerToken = typeof owner.data === "string" ? owner.data : null;
    if (!owner.error && ownerToken && ownerToken !== data.token) {
      const parentStatus = await supabase.rpc("public_registration_status", {
        _token: ownerToken,
      });
      if (parentStatus.error) throw new Error(parentStatus.error.message);
      const p = parentStatus.data as { register_path?: string | null; payment: RawPayment } | null;
      if (p) {
        parentFacts = {
          token: ownerToken,
          registerPath: p.register_path ?? null,
          payment: p.payment,
        };
      }
    }
    const paymentOwner = resolvePaymentOwner(
      {
        token: data.token,
        registerPath: raw.register_path ?? null,
        paymentStatus: raw.payment?.status ?? null,
        paymentMethod: raw.payment?.method ?? null,
      },
      parentFacts
        ? {
            token: parentFacts.token,
            registerPath: parentFacts.registerPath,
            paymentStatus: parentFacts.payment?.status ?? null,
            paymentMethod: parentFacts.payment?.method ?? null,
          }
        : null,
    );
    const effectivePayment = paymentOwner.inherited ? (parentFacts?.payment ?? null) : raw.payment;

    const { resolveCommunityWhatsappUrl } =
      await import("@/services/registration/communityWhatsapp.server");
    const communityWhatsappUrl = await resolveCommunityWhatsappUrl(raw.register_path ?? null);
    const { resolveRegistrationAvatar } = await import("./playerAvatar.server");
    const playerAvatarSlug = await resolveRegistrationAvatar(data.token);

    return {
      status: raw.status,
      approvalMode: raw.approval_mode,
      registrationNumber: raw.registration_number,
      tournamentName: raw.tournament_name,
      eventName: raw.event_name ?? null,
      schedule: raw.schedule?.start_date
        ? {
            startDate: raw.schedule.start_date,
            endDate: raw.schedule.end_date ?? null,
            startTime: raw.schedule.start_time ?? null,
          }
        : null,
      playerName: raw.player_name ?? null,
      playerAvatarSlug,
      organization: raw.organization
        ? { name: raw.organization.name, logoUrl: raw.organization.logo_url ?? null }
        : null,
      venue: raw.venue
        ? {
            name: raw.venue.name,
            address: raw.venue.address ?? null,
            mapsUrl: raw.venue.maps_url ?? null,
          }
        : null,
      registerPath: raw.register_path ?? null,
      submittedAt: raw.submitted_at,
      paymentStatus: paymentOwner.paymentStatus,
      paymentMethod: paymentOwner.paymentMethod,
      communityWhatsappUrl,
      paymentToken: paymentOwner.token,
      paymentRegisterPath: paymentOwner.registerPath,
      paymentInherited: paymentOwner.inherited,
      confirmation: resolveConfirmation({
        registration: { status: raw.status, registrationNumber: raw.registration_number },
        payment: effectivePayment
          ? {
              status: effectivePayment.status,
              hasProof: effectivePayment.has_proof,
              method: effectivePayment.method ?? null,
            }
          : null,
        form: { approvalMode: raw.approval_mode },
      }),
    };
  });
