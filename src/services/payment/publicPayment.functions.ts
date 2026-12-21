// Phase 3.1 — the anonymous payment read/write path (ADR-0028 §7).
//
// Mirrors src/services/registration/publicRegistration.functions.ts exactly:
// an anonymous RLS-scoped client, narrow SECURITY DEFINER functions, and every
// domain decision delegated to the engine:
//   requirement → resolvePaymentRequirement
//   proof       → validatePaymentProof
//   money copy  → formatPaymentAmount
//
// No automated extraction and no gateway: the screenshot is stored and an
// organizer reads it by hand during verification (ADR-0033).

import { isProofAwaitingReview } from "@/lib/payment/proofState";
import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  evaluateProofRateLimit,
  formatPaymentAmount,
  formatRetryAfter,
  getPaymentProvider,
  isManualProofAllowed,
  PAYMENT_MANUAL_NOT_ALLOWED,
  PAYMENT_MANUAL_NOT_ALLOWED_MESSAGE,
  parsePaymentInstructions,
  resolvePaymentRequirement,
  validatePaymentProof,
  type OrganizationPaymentMethodConfig,
  type PaymentProviderId,
  type PaymentStatus,
  type TournamentPaymentSettings,
} from "@/lib/payment";
import type {
  RegistrationApprovalMode,
  RegistrationStatus,
} from "@/services/registration/registration.types";
import { resolveCashfreeCheckoutGate } from "@/lib/payment/cashfree/enablement";
import { resolvePayuCheckoutGate } from "@/lib/payment/payu/enablement";
import { registrationTokenSchema, submitPaymentProofSchema } from "./payment.schema";
import { PAYMENT_PROOF_BUCKET, PAYMENT_QR_BUCKET, toAmount } from "./payment.repo";
import type { PublicPaymentContext, PublicPaymentReceipt } from "./payment.types";
import { publishRegistrationSubmittedByToken } from "@/services/registration/submissionNotification.server";

export class PublicPaymentNotFound extends Error {
  constructor() {
    super("This payment link is not available.");
    this.name = "PublicPaymentNotFound";
  }
}

export class PublicPaymentRejected extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PublicPaymentRejected";
    this.code = code;
  }
}

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  PAYMENT_REGISTRATION_NOT_FOUND: "This payment link is not available.",
  PAYMENT_REGISTRATION_CLOSED: "This registration has already been decided.",
  PAYMENT_NOT_REQUIRED: "No payment is required for this registration.",
  PAYMENT_NOT_CONFIGURED: "The organizer has not finished setting up payments.",
  PAYMENT_PROOF_REQUIRED: "A payment screenshot is required.",
  PAYMENT_PROOF_INVALID: "The uploaded screenshot could not be matched to this registration.",
  PAYMENT_ALREADY_DECIDED: "This payment has already been reviewed by the organizer.",
  // Phase 6.3 P0 #1 — hosted-checkout tournaments never accept manual proof.
  [PAYMENT_MANUAL_NOT_ALLOWED]: PAYMENT_MANUAL_NOT_ALLOWED_MESSAGE,
};

function rejectionFrom(message: string): PublicPaymentRejected | null {
  for (const code of Object.keys(ERROR_MESSAGES)) {
    if (message.includes(code)) return new PublicPaymentRejected(code, ERROR_MESSAGES[code]!);
  }
  return null;
}

// Phase 3.2 — server-side upload rate limit. Workers are stateless, so this is
// a best-effort per-instance guard on top of the client-side limiter and the
// storage policies; the durable limit lands with the verification phase.
const proofAttempts = new Map<string, readonly number[]>();

function enforceProofRateLimit(registrationToken: string): void {
  const result = evaluateProofRateLimit(proofAttempts.get(registrationToken) ?? [], Date.now());
  proofAttempts.set(registrationToken, result.attempts);
  if (!result.allowed) {
    throw new PublicPaymentRejected(
      "PAYMENT_RATE_LIMITED",
      `Too many payment submissions. Please wait ${formatRetryAfter(result.retryAfterMs)} and try again.`,
    );
  }
}

/** Anonymous, RLS-scoped client. Keys are read at request time (ADR-0014). */
function anonClient(): SupabaseClient {
  return createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

interface RawContext {
  registration: {
    reference: string;
    status: RegistrationStatus;
    tournament_name: string | null;
    approval_mode: RegistrationApprovalMode | null;
  };
  settings: {
    provider: PaymentProviderId | null;
    entry_fee: string | number;
    currency: string;
    custom_instructions: string | null;
    allow_free_registration: boolean;
  } | null;
  method: {
    id: string;
    organization_name: string;
    provider: PaymentProviderId;
    method: OrganizationPaymentMethodConfig["method"];
    qr_image_path: string | null;
    upi_id: string | null;
    account_holder_name: string | null;
    instructions: string | null;
    active: boolean;
  } | null;
  payment: {
    status: PaymentStatus;
    amount: string | number;
    currency: string;
    utr: string | null;
    has_screenshot: boolean;
    submitted_at: string;
    reupload_requested_at?: string | null;
    verification_note?: string | null;
  } | null;
  organization: { id: string; name: string };
  upload_prefix: string;
}

function decorate(raw: RawContext): PublicPaymentContext {
  const settings: TournamentPaymentSettings | null = raw.settings
    ? {
        provider: raw.settings.provider,
        entryFee: raw.payment ? toAmount(raw.payment.amount) : toAmount(raw.settings.entry_fee),
        currency: raw.settings.currency,
        customInstructions: raw.settings.custom_instructions,
        allowFreeRegistration: raw.settings.allow_free_registration,
      }
    : null;

  const method: OrganizationPaymentMethodConfig | null = raw.method
    ? {
        organizationName: raw.method.organization_name,
        provider: raw.method.provider,
        method: raw.method.method,
        qrImagePath: raw.method.qr_image_path,
        upiId: raw.method.upi_id,
        accountHolderName: raw.method.account_holder_name,
        instructions: raw.method.instructions,
        active: raw.method.active,
      }
    : null;

  const requirement = resolvePaymentRequirement({ settings, method });

  const instructionCopy = parsePaymentInstructions([
    method?.instructions,
    settings?.customInstructions,
  ]);

  return {
    registration: {
      reference: raw.registration.reference,
      status: raw.registration.status,
      tournamentName: raw.registration.tournament_name,
      approvalMode: raw.registration.approval_mode,
    },
    requirement,
    // Sandbox-gated hosted checkout. Resolved on the server: the browser cannot
    // turn the gateway on, and the provider registry still says unavailable.
    gateway: gatewayAvailability(requirement.provider, requirement.method),
    allowPayLater: settings?.allowFreeRegistration ?? false,
    // Phase 6.3 P1 #3 — a gateway (Cashfree) tournament never receives manual
    // payment data in the browser, even when the organization payment-method
    // row still carries a UPI ID, QR path or manual copy from an earlier setup.
    // The contract shape is unchanged; only manual-only fields are withheld.
    instructions:
      requirement.required && requirement.ready && method
        ? requirement.method === "gateway"
          ? {
              organizationName: method.organizationName,
              upiId: null,
              accountHolderName: null,
              mobileNumber: null,
              qrImagePath: null,
              text: [],
            }
          : {
              organizationName: method.organizationName,
              upiId: method.upiId,
              accountHolderName: method.accountHolderName,
              mobileNumber: instructionCopy.mobileNumber,
              qrImagePath: method.qrImagePath,
              text: instructionCopy.text,
            }
        : null,
    payment: raw.payment
      ? {
          status: raw.payment.status,
          amount: toAmount(raw.payment.amount),
          currency: raw.payment.currency,
          utr: raw.payment.utr,
          hasScreenshot: raw.payment.has_screenshot,
          submittedAt: raw.payment.submitted_at,
          reuploadRequestedAt: raw.payment.reupload_requested_at ?? null,
          verificationNote: raw.payment.verification_note ?? null,
        }
      : null,
    uploadPrefix: raw.upload_prefix,
    proofBucket: PAYMENT_PROOF_BUCKET,
    qrBucket: PAYMENT_QR_BUCKET,
  };
}

/**
 * Phase 5 — is hosted checkout offerable for this requirement? Server-side only
 * and per provider: a manual `qr_upi` tournament is never affected.
 */
function gatewayAvailability(
  provider: PaymentProviderId | null,
  method: PublicPaymentContext["requirement"]["method"],
): PublicPaymentContext["gateway"] {
  if (provider === "payu" && method === "gateway") {
    // Phase 9.2 — PayU test-mode checkout, server-side opt-in only.
    const payu = resolvePayuCheckoutGate();
    return {
      enabled: payu.enabled,
      provider,
      mode: payu.enabled ? payu.mode : null,
      reason: payu.reason,
    };
  }
  if (provider !== "cashfree" || method !== "gateway") {
    return { enabled: false, provider, mode: null, reason: "not_a_gateway_provider" };
  }
  const gate = resolveCashfreeCheckoutGate();
  return {
    enabled: gate.enabled,
    provider,
    mode: gate.enabled ? "sandbox" : null,
    reason: gate.reason,
  };
}

/** Server-only loader, shared by both entry points below. */
async function loadContext(
  supabase: SupabaseClient,
  registrationToken: string,
): Promise<PublicPaymentContext> {
  const { data, error } = await supabase.rpc("public_payment_context", {
    _registration_token: registrationToken,
  });
  if (error) {
    const rejection = rejectionFrom(error.message);
    if (rejection) throw rejection;
    throw new Error(error.message);
  }
  if (!data) throw new PublicPaymentNotFound();
  return decorate(data as unknown as RawContext);
}

/**
 * Resolves what a registrant owes from their registration token. The amount and
 * the provider are always resolved server-side; the client is never trusted
 * with either.
 */
export const getPublicPaymentContext = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => registrationTokenSchema.parse(data))
  .handler(({ data }): Promise<PublicPaymentContext> =>
    loadContext(anonClient(), data.registrationToken),
  );

/**
 * Records a manual payment. The screenshot has already been uploaded to the
 * private proof bucket under this registration's own prefix; SQL re-checks the
 * path, re-resolves the amount and appends the audit event.
 */
export const submitPublicPaymentProof = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => submitPaymentProofSchema.parse(data))
  .handler(async ({ data }): Promise<PublicPaymentReceipt> => {
    enforceProofRateLimit(data.registrationToken);
    const supabase = anonClient();

    const context = await loadContext(supabase, data.registrationToken);
    if (!context.requirement.required) {
      throw new PublicPaymentRejected(
        "PAYMENT_NOT_REQUIRED",
        ERROR_MESSAGES["PAYMENT_NOT_REQUIRED"]!,
      );
    }
    if (!context.requirement.ready) {
      throw new PublicPaymentRejected(
        "PAYMENT_NOT_CONFIGURED",
        context.requirement.reason || ERROR_MESSAGES["PAYMENT_NOT_CONFIGURED"]!,
      );
    }

    // Phase 6.3 P0 #1 — pre-flight isolation. The database raises the same
    // code (the endpoint is anonymous, so SQL is the security boundary); this
    // check keeps a gateway tournament from ever reaching the write path.
    if (!isManualProofAllowed(context.requirement.method)) {
      throw new PublicPaymentRejected(
        PAYMENT_MANUAL_NOT_ALLOWED,
        PAYMENT_MANUAL_NOT_ALLOWED_MESSAGE,
      );
    }

    // Idempotent: proof already awaiting review is returned as-is, so a
    // refresh, revisit or double-click never replaces it or re-notifies.
    if (context.payment && isProofAwaitingReview(context.payment)) {
      const existing = context.payment;
      return {
        reference: context.registration.reference,
        paymentStatus: existing.status,
        registrationStatus: context.registration.status,
        amount: existing.amount,
        currency: existing.currency,
        formattedAmount: formatPaymentAmount(existing.amount, existing.currency),
        utr: existing.utr,
        submittedAt: existing.submittedAt,
      };
    }

    const provider = getPaymentProvider(context.requirement.provider!);
    // Engine validation runs server-side too: the browser is never trusted.
    const proof = validatePaymentProof(
      { screenshotPath: data.screenshotPath, utr: data.utr, notes: data.notes },
      { requireScreenshot: provider.capabilities.requiresProofUpload },
    );
    if (!proof.screenshotPath?.startsWith(`${context.uploadPrefix}/`)) {
      throw new PublicPaymentRejected(
        "PAYMENT_PROOF_INVALID",
        ERROR_MESSAGES["PAYMENT_PROOF_INVALID"]!,
      );
    }

    const { data: receipt, error } = await supabase.rpc("public_submit_payment_proof", {
      _registration_token: data.registrationToken,
      _screenshot_path: proof.screenshotPath,
      _utr: proof.utr,
      _notes: proof.notes,
    });
    if (error) {
      const rejection = rejectionFrom(error.message);
      if (rejection) throw rejection;
      throw new Error(error.message);
    }

    const row = receipt as unknown as {
      reference: string;
      payment_status: PaymentStatus;
      registration_status: RegistrationStatus;
      amount: string | number;
      currency: string;
      utr: string | null;
      submitted_at: string;
    };

    const amount = toAmount(row.amount);

    // Phase 5.5 — for a paid tournament the registrant only finishes here, so
    // `registration.submitted` is published now rather than at intake. The
    // publisher keys on the registration, so a second screenshot uploaded
    // before review does not send a second message. Best-effort: never blocks
    // or fails the payment submission.
    await publishRegistrationSubmittedByToken(supabase, data.registrationToken, {
      organizationName: context.instructions?.organizationName ?? null,
      tournamentName: context.registration.tournamentName,
    });

    return {
      reference: row.reference,
      paymentStatus: row.payment_status,
      registrationStatus: row.registration_status,
      amount,
      currency: row.currency,
      formattedAmount: formatPaymentAmount(amount, row.currency),
      utr: row.utr,
      submittedAt: row.submitted_at,
    };
  });
