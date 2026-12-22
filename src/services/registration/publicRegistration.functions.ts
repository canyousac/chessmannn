// Phase 2.4 — the anonymous registration read/write path (ADR-0027 §7).
//
// Everything domain-shaped is delegated:
//   validation  → buildRegistrationSchema / validateRegistrationAnswers
//   visibility  → visibleFields / isFieldRequired (inside the compiler)
//   capacity    → resolveCapacity
//   duplicates  → scoreDuplicates / applyDuplicatePolicy
//   projection  → projectRegistration
// This module only moves data between those engines and the SECURITY DEFINER
// functions that anonymous callers are allowed to touch.

import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getRequestIP } from "@tanstack/react-start/server";

import { withMandatoryEmail } from "@/lib/registration/mandatoryEmail";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import { resolveCapacity } from "@/lib/registration/capacity";
import {
  applyDuplicatePolicy,
  scoreDuplicates,
  type DuplicateCandidate,
} from "@/lib/registration/duplicate-scoring";
import { projectRegistration } from "@/lib/registration/submission";
import { resolveRegistrationAvailability } from "@/lib/registration/availability";
import { validateRegistrationAnswers } from "@/lib/registration/validation";
import { invalidPhotoAnswerKeys } from "@/lib/registration/photo";
import { SlidingWindowRateLimiter } from "@/lib/registration/rate-limit";
import { createSubmissionDeduper } from "@/lib/registration/submissionGuard";
import { isPaymentRequiredForRegistration } from "@/services/payment/paymentRequirement.server";

import { publicSubmitSchema, publicTokenSchema } from "./publicRegistration.schema";
import { publishRegistrationSubmittedByToken } from "./submissionNotification.server";
import type { PublicRegistrationReceipt, PublicRegistrationView } from "./publicRegistration.types";
import type { RegistrationJson } from "./registration.types";

export class PublicRegistrationNotFound extends Error {
  constructor() {
    super("This registration link is not available.");
    this.name = "PublicRegistrationNotFound";
  }
}

export class PublicRegistrationRejected extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PublicRegistrationRejected";
    this.code = code;
  }
}

/** Anonymous, RLS-scoped client. Keys are read at request time (ADR-0014). */
function anonClient(): SupabaseClient {
  return createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Per-worker first line of defence; SQL enforces the authoritative limit. */
const submissionLimiter = new SlidingWindowRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

/** Idempotency: a retried submission with the same key returns the same receipt. */
const submissionDeduper = createSubmissionDeduper<PublicRegistrationReceipt>();

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  REGISTRATION_NOT_FOUND: "This registration link is not available.",
  REGISTRATION_CLOSED: "Registrations are closed",
  REGISTRATION_NOT_OPEN: "Registration has not opened yet.",
  REGISTRATION_UNAVAILABLE: "Registration is unavailable for this tournament.",
  REGISTRATION_FULL: "Registration is full and the waiting list is not available.",
  REGISTRATION_RATE_LIMITED: "Too many submissions from these details. Please try again later.",
  REGISTRATION_INVALID: "The submitted registration could not be accepted.",
};

function rejectionFrom(message: string): PublicRegistrationRejected | null {
  for (const code of Object.keys(ERROR_MESSAGES)) {
    if (message.includes(code)) return new PublicRegistrationRejected(code, ERROR_MESSAGES[code]!);
  }
  return null;
}

type RawView = Omit<
  PublicRegistrationView,
  "availability" | "acceptingSubmissions" | "closedReason"
>;

function decorate(raw: RawView): PublicRegistrationView {
  const capacity = resolveCapacity({
    capacity: raw.form.capacity,
    approved: raw.counts.approved,
    pending: raw.counts.pending,
    waitlisted: raw.counts.waitlisted,
    waitlistEnabled: raw.form.waitlist_enabled,
  });

  // One authoritative decision, shared with the organizer UI and mirrored by
  // the SQL write path.
  const resolved = resolveRegistrationAvailability({
    formStatus: raw.form.status,
    opensAt: raw.form.opens_at,
    closesAt: raw.form.closes_at,
    tournamentStatus: raw.tournament?.status ?? null,
    eventStatus: raw.event?.status ?? null,
    capacity,
  });

  return {
    ...raw,
    fields: withMandatoryEmail(raw.fields ?? []),
    availability: {
      isUnlimited: capacity.isUnlimited,
      isFull: capacity.isFull,
      availableSeats: capacity.isUnlimited ? null : capacity.availableSeats,
      waitlisted: capacity.waitlisted,
      decision: capacity.decision,
      reason: capacity.reason,
      state: resolved.state,
    },
    acceptingSubmissions: resolved.isOpen,
    closedReason: resolved.reason,
  };
}

async function loadView(supabase: SupabaseClient, token: string): Promise<PublicRegistrationView> {
  const { data, error } = await supabase.rpc("public_registration_view", { _token: token });
  if (error) throw new Error(error.message);
  if (!data) throw new PublicRegistrationNotFound();
  const raw = data as unknown as RawView;
  if (raw.event && raw.event.description === undefined) {
    raw.event = { ...raw.event, description: await loadEventDescription(token) };
  }
  return decorate(raw);
}

/**
 * The view RPC omits the event's "About the event" text. Resolve it server-side
 * from the form's event (directly or through its tournament). Only the
 * description of a non-draft event is returned.
 */
async function loadEventDescription(token: string): Promise<string | null> {
  try {
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const { data: form } = await admin
      .from("registration_forms")
      .select("event_id, tournament_id")
      .eq("public_token", token)
      .maybeSingle();
    const f = form as { event_id: string | null; tournament_id: string | null } | null;
    let eventId = f?.event_id ?? null;
    if (!eventId && f?.tournament_id) {
      const { data: t } = await admin
        .from("tournaments")
        .select("event_id")
        .eq("id", f.tournament_id)
        .maybeSingle();
      eventId = (t as { event_id: string | null } | null)?.event_id ?? null;
    }
    if (!eventId) return null;
    const { data: ev } = await admin
      .from("events")
      .select("description")
      .eq("id", eventId)
      .neq("status", "draft")
      .maybeSingle();
    return (ev as { description: string | null } | null)?.description ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolves a published registration form from its public token. Draft forms are
 * indistinguishable from missing ones; closed forms resolve but do not accept
 * submissions.
 */
export const getPublicRegistrationForm = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => publicTokenSchema.parse(data))
  .handler(({ data }): Promise<PublicRegistrationView> => loadView(anonClient(), data.token));

/** Shared anonymous loader for a public registration form token. */
export function loadPublicRegistrationViewByToken(token: string): Promise<PublicRegistrationView> {
  return loadView(anonClient(), token);
}

/**
 * Phase 5.2 / 5.5 — publishes `registration.submitted` after a successful
 * intake, but only for tournaments that ask for no payment. When a payment is
 * required the registrant has not finished yet, so the same event is published
 * from the payment step instead (see
 * `src/services/payment/publicPayment.functions.ts`).
 *
 * Additive side-effect: every failure is swallowed, so the submission result is
 * never affected.
 */
async function publishSubmittedNotification(
  supabase: SupabaseClient,
  publicToken: string,
  projection: { fullName: string; email: string | null; phone: string | null },
  view: PublicRegistrationView,
): Promise<void> {
  try {
    if (await isPaymentRequiredForRegistration(supabase, publicToken)) return;
    await publishRegistrationSubmittedByToken(supabase, publicToken, {
      organizationName: view.organization.name,
      tournamentName: view.tournament?.name ?? view.event?.name ?? view.form.name,
      fullName: projection.fullName,
      email: projection.email,
      phone: projection.phone,
    });
  } catch (cause) {
    console.error("[notifications] registration.submitted wiring failed", cause);
  }
}

interface ProbeRow {
  candidate_id: string;
  candidate_name: string | null;
  name_similarity: number | null;
  email_match: boolean | null;
  phone_match: boolean | null;
  dob_match: boolean | null;
}

/**
 * Submits a registration. The engine validates the answers again server-side —
 * client-side validation is never trusted — and the SQL write path re-resolves
 * capacity from live counts before assigning `pending` or `waitlisted`.
 */
export const submitPublicRegistration = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => publicSubmitSchema.parse(data))
  .handler(({ data }): Promise<PublicRegistrationReceipt> =>
    submissionDeduper.run(
      data.submissionKey ? `form:${data.token}:${data.submissionKey}` : null,
      async () => {
        if (data.website.trim() !== "") {
          throw new PublicRegistrationRejected(
            "REGISTRATION_INVALID",
            ERROR_MESSAGES["REGISTRATION_INVALID"]!,
          );
        }

        let ip = "unknown";
        try {
          ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
        } catch {
          ip = "unknown";
        }
        if (!submissionLimiter.check(`${data.token}:${ip}`).allowed) {
          throw new PublicRegistrationRejected(
            "REGISTRATION_RATE_LIMITED",
            ERROR_MESSAGES["REGISTRATION_RATE_LIMITED"]!,
          );
        }

        const supabase = anonClient();
        const view = await loadView(supabase, data.token);
        if (!view.acceptingSubmissions) {
          throw new PublicRegistrationRejected(
            "REGISTRATION_CLOSED",
            view.closedReason ?? ERROR_MESSAGES["REGISTRATION_CLOSED"]!,
          );
        }

        const fields = normalizeFields(withMandatoryEmail(view.fields));
        const validation = validateRegistrationAnswers(fields, data.answers);
        if (!validation.ok) {
          throw new PublicRegistrationRejected(
            "REGISTRATION_INVALID",
            validation.issues.map((issue) => issue.message).join("\n"),
          );
        }
        if (invalidPhotoAnswerKeys(fields, validation.answers, view.form.id).length > 0) {
          throw new PublicRegistrationRejected(
            "REGISTRATION_INVALID",
            "Please upload your photo again.",
          );
        }

        const projection = projectRegistration(validation.answers);
        if (projection.fullName === "") {
          throw new PublicRegistrationRejected("REGISTRATION_INVALID", "A full name is required.");
        }

        // Duplicate detection: the probe is an existence oracle, the scoring is the
        // shared Phase 2.2 engine.
        const { data: probeRows, error: probeError } = await supabase.rpc(
          "public_registration_probe",
          {
            _token: data.token,
            _normalized_name: projection.normalizedName,
            _email: projection.email,
            _phone: projection.phone,
            _dob: projection.dob,
          },
        );
        if (probeError) throw new Error(probeError.message);

        const candidates: DuplicateCandidate[] = ((probeRows ?? []) as ProbeRow[]).map((row) => ({
          id: row.candidate_id,
          fullName: row.candidate_name,
          email: row.email_match ? projection.email : null,
          phone: row.phone_match ? projection.phone : null,
          dob: row.dob_match ? projection.dob : null,
        }));

        const report = scoreDuplicates(
          {
            fullName: projection.fullName,
            email: projection.email,
            phone: projection.phone,
            dob: projection.dob,
          },
          candidates,
          { limit: 5 },
        );
        // Public submissions are never auto-rejected: the decision is recorded for
        // the organizer's Phase 2.5 review queue.
        const decision = applyDuplicatePolicy("warn", report);

        const { data: receipt, error } = await supabase.rpc("public_submit_registration", {
          _token: data.token,
          _answers: validation.answers as unknown as Record<string, RegistrationJson>,
          _full_name: projection.fullName,
          _normalized_name: projection.normalizedName,
          _email: projection.email,
          _phone: projection.phone,
          _dob: projection.dob,
          _rating: projection.rating,
          _federation: projection.federation,
          _duplicate_report: {
            decision,
            highestConfidence: report.highestConfidence,
            matches: report.matches.map((match) => ({
              candidateId: match.candidateId,
              score: match.score,
              confidence: match.confidence,
              reason: match.reason,
            })),
          },
        });

        if (error) {
          const rejection = rejectionFrom(error.message);
          if (rejection) throw rejection;
          throw new Error(error.message);
        }

        const row = receipt as unknown as {
          reference: string;
          public_token: string;
          status: PublicRegistrationReceipt["status"];
          waitlist_position: number | null;
        };

        // Phase 5.2 — notification side-effect. Never blocks or fails the
        // submission: every read and publish below is best-effort.
        await publishSubmittedNotification(supabase, row.public_token, projection, view);

        return {
          reference: row.reference,
          registrationToken: row.public_token,
          status: row.status,
          waitlistPosition: row.waitlist_position ?? null,
          duplicateNotice:
            report.matches.length > 0
              ? "We found similar registrations. Yours was still submitted — the organizer will check for duplicates."
              : null,
          confirmationMessage: view.form.confirmation_message,
        };
      },
    ),
  );
