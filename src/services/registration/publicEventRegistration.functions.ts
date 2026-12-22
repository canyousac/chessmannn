// Public event-level registration (Phase 3).
//
// One shareable event URL where a player registers ONCE and selects one or more
// eligible tournaments of that event.
//
// This is NOT a parallel registration system. The SQL write path
// (public_submit_event_registration) fans the submission out into ordinary
// tournament-scoped `registrations` rows — one per selected tournament, linked
// back by `parent_registration_id`. Capacity, waitlisting, tournament-scoped
// registration numbering, the organizer inbox, approval into
// `tournament_players` and payments therefore all keep working unchanged.
//
// Everything domain-shaped is delegated, exactly as in publicRegistration:
//   validation → validateRegistrationAnswers   projection → projectRegistration
//   selection  → buildTournamentOptions / validateTournamentSelection
//   duplicates → scoreDuplicates / applyDuplicatePolicy

import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getRequestIP } from "@tanstack/react-start/server";

import { getPublicSupabaseServerConfig } from "@/integrations/supabase/config";

import {
  buildTournamentOptions,
  validateEventTournamentSubmission,
  type EventRegistrationEntry,
  type EventSelectableTournament,
  type EventTournamentOption,
} from "@/lib/registration/eventEntries";
import {
  filterAvailableTournaments,
  normalizeTournamentSelection,
  DEFAULT_TOURNAMENT_SELECTION,
  type TournamentSelectionConfig,
} from "@/lib/registration/tournamentSelection";
import { withMandatoryEmail } from "@/lib/registration/mandatoryEmail";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import {
  applyDuplicatePolicy,
  scoreDuplicates,
  type DuplicateCandidate,
} from "@/lib/registration/duplicate-scoring";
import { SlidingWindowRateLimiter } from "@/lib/registration/rate-limit";
import { createSubmissionDeduper } from "@/lib/registration/submissionGuard";
import { projectRegistration } from "@/lib/registration/submission";
import { validateRegistrationAnswers } from "@/lib/registration/validation";
import { invalidPhotoAnswerKeys } from "@/lib/registration/photo";
import type { RegistrationFieldDescriptor } from "@/lib/registration/fieldTypes";

import { classifyRpcError, encodeEventFailure } from "./publicEventRegistration.diagnostics";
import {
  eventFormTokenSchema,
  eventRegistrationTokenSchema,
  eventSlugSchema,
  eventSubmitSchema,
} from "./publicEventRegistration.schema";

import type { RegistrationJson, RegistrationStatus } from "./registration.types";

export interface PublicEventRegistrationTournament {
  name: string;
  slug: string;
  token: string;
  status: "published";
  capacity: number | null;
  entry_fee: number;
  currency: string;
}

export interface PublicEventSummary {
  name: string;
  slug: string;
  description: string | null;
  venue: string | null;
  city: string | null;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
}

export interface PublicEventRegistrationIndex {
  event: PublicEventSummary;
  tournaments: PublicEventRegistrationTournament[];
}

/** The event-level form definition, shaped like a per-tournament form. */
export interface PublicEventFormSummary {
  id: string;
  public_token: string;
  name: string;
  description: string | null;
  status: "published";
  version: number;
  opens_at: string | null;
  closes_at: string | null;
  capacity: number | null;
  waitlist_enabled: boolean;
  confirmation_message: string | null;
  venue: string | null;
  entry_fee: string | null;
  contact_name: string | null;
  contact_email: string | null;
  rules: string | null;
}

/** The single event-level entry fee, resolved from the event form. */
export interface PublicEventFee {
  amount: number;
  currency: string;
}

export interface PublicEventRegistrationForm {
  event: PublicEventSummary & { id: string };
  /** Null when the organizer has not published an event-level form. */
  form: PublicEventFormSummary | null;
  fields: RegistrationFieldDescriptor[];
  /** The tournaments the organizer made available, with their selectability. */
  tournaments: EventTournamentOption[];
  /** How many tournaments a participant may pick, and which ones are offered. */
  selection: TournamentSelectionConfig;
  /**
   * One fee for the whole event, charged once per registration. Null when the
   * event is free. Never derived from the tournament selection.
   */
  fee: PublicEventFee | null;
  /** Whether the saved event registration form has a fixed coupon configured. */
  couponEnabled: boolean;
  /** False when the event window is shut; individual rows carry their own state. */
  acceptingSubmissions: boolean;
  closedReason: string | null;
}

export interface PublicEventRegistrationReceipt {
  reference: string;
  registrationToken: string;
  status: RegistrationStatus;
  confirmationMessage: string | null;
  duplicateNotice: string | null;
  entries: EventRegistrationEntry[];
}

export interface PublicEventRegistrationStatus {
  registrationId: string;
  status: RegistrationStatus;
  fullName: string;
  reference: string;
  submittedAt: string;
  event: {
    name: string;
    slug: string;
    venue: string | null;
    city: string | null;
    start_date: string | null;
    end_date: string | null;
  };
  entries: EventRegistrationEntry[];
}

export class PublicEventRegistrationNotFound extends Error {
  constructor(slug: string) {
    super(`No public event registration found for "${slug}".`);
    this.name = "PublicEventRegistrationNotFound";
  }
}

export class PublicEventRegistrationRejected extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PublicEventRegistrationRejected";
    this.code = code;
  }
}

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  REGISTRATION_NOT_FOUND: "This event registration link is not available.",
  REGISTRATION_CLOSED: "Registrations are closed",
  REGISTRATION_NOT_OPEN: "Registration for this event has not opened yet.",
  REGISTRATION_UNAVAILABLE: "Registration is unavailable for this event.",
  REGISTRATION_NO_TOURNAMENT_SELECTED: "Select at least one tournament to enter.",
  REGISTRATION_TOURNAMENT_INELIGIBLE:
    "One of the selected tournaments is no longer open for entries.",
  REGISTRATION_TOURNAMENT_CLOSED: "Entries for one of the selected tournaments are closed.",
  REGISTRATION_TOURNAMENT_FULL:
    "One of the selected tournaments is full and has no waiting list. Please deselect it.",
  REGISTRATION_RATE_LIMITED: "Too many submissions from these details. Please try again later.",
  REGISTRATION_INVALID: "The submitted registration could not be accepted.",
};

function rejectionFrom(message: string): PublicEventRegistrationRejected | null {
  // Longest code first so REGISTRATION_TOURNAMENT_* never matches a prefix.
  const codes = Object.keys(ERROR_MESSAGES).sort((a, b) => b.length - a.length);
  for (const code of codes) {
    if (message.includes(code)) {
      return new PublicEventRegistrationRejected(code, ERROR_MESSAGES[code]!);
    }
  }
  return null;
}

/**
 * Anonymous, RLS-scoped client. Keys are read at request time (ADR-0014); the
 * existing project's public anon config is the same source public discovery
 * uses, so local previews without private env files still read public forms.
 */
function anonClient(): SupabaseClient {
  const { url, key } = getPublicSupabaseServerConfig();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/**
 * Turns a Supabase RPC error into a classified, player-safe Error. The raw
 * database message is logged server-side only (no PII: slug + codes).
 */
function rpcFailure(
  fn: string,
  slug: string,
  error: { message?: string | null; code?: string | null },
): Error {
  const code = classifyRpcError(error);
  console.error(
    `[event-registration] ${fn} failed slug=${slug} code=${code} pg=${error.code ?? "none"}: ${error.message ?? ""}`,
  );
  return new Error(encodeEventFailure(code));
}

/** Per-worker first line of defence; SQL enforces the authoritative limit. */
const submissionLimiter = new SlidingWindowRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

/** Idempotency: a retried submission with the same key returns the same receipt. */
const eventSubmissionDeduper = createSubmissionDeduper<PublicEventRegistrationReceipt>();

interface ProbeRow {
  candidate_id: string;
  candidate_name: string | null;
  name_similarity: number;
  email_match: boolean;
  phone_match: boolean;
  dob_match: boolean;
}

interface RawEventForm {
  event: PublicEventSummary & { id: string };
  form: PublicEventFormSummary | null;
  fields: RegistrationFieldDescriptor[];
  tournaments: EventSelectableTournament[];
}

function normalizeSelectable(rows: readonly EventSelectableTournament[]) {
  return rows.map((row) => ({
    ...row,
    entry_fee: Number(row.entry_fee ?? 0),
    consumed: Number(row.consumed ?? 0),
    waiting: Number(row.waiting ?? 0),
  }));
}

/**
 * The organizer's selection configuration plus the single event-level entry
 * fee, read anonymously off the published form row. A missing row falls back to
 * the defaults; a *failed read* is never treated as free — see below.
 */
interface EventFormConfig {
  selection: TournamentSelectionConfig;
  fee: PublicEventFee | null;
  couponEnabled: boolean;
}

/** Reads the organizer's selection rule AND the single event-level entry fee. */
async function readFormConfig(
  supabase: SupabaseClient,
  formId: string | null,
): Promise<EventFormConfig> {
  if (!formId) {
    return { selection: { ...DEFAULT_TOURNAMENT_SELECTION }, fee: null, couponEnabled: false };
  }
  const { data, error } = await supabase
    .from("registration_forms")
    .select("tournament_selection, payment_entry_fee, payment_currency, coupon_enabled")
    .eq("id", formId)
    .maybeSingle();
  // A read failure means the amount is UNKNOWN, not zero. Swallowing it into a
  // free fallback is what made the summary say "Free" while the payment step
  // (which resolves the very same column through a security-definer function)
  // said ₹300. Surface it so the page keeps its loading/error state instead.
  if (error) {
    throw new Error("We could not load this event's registration fee. Please refresh and retry.");
  }
  if (!data) {
    return { selection: { ...DEFAULT_TOURNAMENT_SELECTION }, fee: null, couponEnabled: false };
  }
  const row = data as {
    tournament_selection: unknown;
    payment_entry_fee?: string | number | null;
    payment_currency?: string | null;
    coupon_enabled?: boolean;
  };
  return {
    selection: normalizeTournamentSelection(row.tournament_selection),
    fee: toEventFee(row.payment_entry_fee, row.payment_currency),
    couponEnabled: row.coupon_enabled === true,
  };
}

/** Presentation value only: the amount owed is re-resolved server-side. */
export function toEventFee(
  amount: string | number | null | undefined,
  currency: string | null | undefined,
): PublicEventFee | null {
  const value = amount === null || amount === undefined ? 0 : Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  return { amount: value, currency: currency ?? "INR" };
}

function decorate(
  raw: RawEventForm,
  selection: TournamentSelectionConfig = DEFAULT_TOURNAMENT_SELECTION,
  fee: PublicEventFee | null = null,
  couponEnabled = false,
): PublicEventRegistrationForm {
  const tournaments = filterAvailableTournaments(
    buildTournamentOptions(normalizeSelectable(raw.tournaments ?? [])),
    selection,
  );

  let closedReason: string | null = null;
  if (raw.form === null) {
    closedReason = "This event does not have a combined registration form.";
  } else if (raw.event.status === "archived" || raw.event.status === "completed") {
    closedReason = ERROR_MESSAGES["REGISTRATION_CLOSED"]!;
  } else if (raw.form.opens_at !== null && Date.now() < Date.parse(raw.form.opens_at)) {
    closedReason = ERROR_MESSAGES["REGISTRATION_NOT_OPEN"]!;
  } else if (raw.form.closes_at !== null && Date.now() > Date.parse(raw.form.closes_at)) {
    closedReason = ERROR_MESSAGES["REGISTRATION_CLOSED"]!;
  } else if (
    selection.mode !== "none" &&
    raw.tournaments?.length > 0 &&
    !tournaments.some((option) => option.selectable)
  ) {
    // An event with no tournaments at all still registers participants: there
    // is simply nothing to select. Only an event that HAS tournaments, none of
    // which is open, is closed for this reason.
    closedReason = "No tournament of this event is open for entries right now.";
  }

  return {
    event: raw.event,
    form: raw.form,
    fields: withMandatoryEmail(raw.fields ?? []),
    tournaments,
    selection,
    fee,
    couponEnabled,
    acceptingSubmissions: closedReason === null,
    closedReason,
  };
}

/**
 * Anonymous read of an event's published tournament registration forms. Kept
 * for the per-tournament chooser fallback, used when an event has no combined
 * event-level form.
 */
export const getPublicEventRegistrationIndex = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => eventSlugSchema.parse(data))
  .handler(async ({ data }): Promise<PublicEventRegistrationIndex> => {
    const supabase = anonClient();
    const { data: payload, error } = await supabase.rpc("public_event_registration_index", {
      _slug: data.slug,
    });
    if (error) throw rpcFailure("public_event_registration_index", data.slug, error);
    if (!payload) throw new PublicEventRegistrationNotFound(data.slug);

    const parsed = payload as unknown as PublicEventRegistrationIndex;
    return {
      event: parsed.event,
      tournaments: (parsed.tournaments ?? []).map((row) => ({
        ...row,
        entry_fee: Number(row.entry_fee ?? 0),
      })),
    };
  });

/**
 * The event-level registration form: one field set plus the tournaments of the
 * event a player may select. `form` is null when the organizer has not
 * published a combined form, and the caller falls back to the chooser.
 */
export async function loadPublicEventRegistrationForm(
  slug: string,
): Promise<PublicEventRegistrationForm> {
  const supabase = anonClient();
  const { data: payload, error } = await supabase.rpc("public_event_registration_form", {
    _slug: slug,
  });
  if (error) throw rpcFailure("public_event_registration_form", slug, error);
  if (!payload) throw new PublicEventRegistrationNotFound(slug);
  const raw = payload as unknown as RawEventForm;
  const config = await readFormConfig(supabase, raw.form?.id ?? null);
  return decorate(raw, config.selection, config.fee, config.couponEnabled);
}

export const getPublicEventRegistrationForm = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => eventSlugSchema.parse(data))
  .handler(({ data }): Promise<PublicEventRegistrationForm> =>
    loadPublicEventRegistrationForm(data.slug),
  );

/**
 * The single anonymous event-level write path. One submission creates one
 * event-scoped parent registration and one ordinary tournament-scoped
 * registration per selected tournament, atomically.
 */
export const submitPublicEventRegistration = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => eventSubmitSchema.parse(data))
  .handler(({ data }): Promise<PublicEventRegistrationReceipt> =>
    eventSubmissionDeduper.run(
      data.submissionKey ? `event:${data.slug}:${data.submissionKey}` : null,
      async () => {
        if (data.website.trim() !== "") {
          throw new PublicEventRegistrationRejected(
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
        if (!submissionLimiter.check(`event:${data.slug}:${ip}`).allowed) {
          throw new PublicEventRegistrationRejected(
            "REGISTRATION_RATE_LIMITED",
            ERROR_MESSAGES["REGISTRATION_RATE_LIMITED"]!,
          );
        }

        const supabase = anonClient();
        const { data: payload, error: viewError } = await supabase.rpc(
          "public_event_registration_form",
          { _slug: data.slug },
        );
        if (viewError) throw new Error(viewError.message);
        if (!payload) throw new PublicEventRegistrationNotFound(data.slug);

        const raw = payload as unknown as RawEventForm;
        const config = await readFormConfig(supabase, raw.form?.id ?? null);
        const view = decorate(raw, config.selection, config.fee, config.couponEnabled);
        if (view.form === null || !view.acceptingSubmissions) {
          throw new PublicEventRegistrationRejected(
            "REGISTRATION_CLOSED",
            view.closedReason ?? ERROR_MESSAGES["REGISTRATION_CLOSED"]!,
          );
        }

        // Selection first: validate the organizer's mode and every submitted id
        // before running duplicate checks or creating the event registration.
        const selection = validateEventTournamentSubmission(
          view.tournaments,
          data.tournamentIds,
          view.selection,
          view.tournaments.length === 0,
        );
        if (!selection.ok) {
          throw new PublicEventRegistrationRejected(
            selection.code ?? "REGISTRATION_INVALID",
            selection.message ?? ERROR_MESSAGES["REGISTRATION_INVALID"]!,
          );
        }

        const fields = normalizeFields(withMandatoryEmail(view.fields));
        const validation = validateRegistrationAnswers(fields, data.answers);
        if (!validation.ok) {
          throw new PublicEventRegistrationRejected(
            "REGISTRATION_INVALID",
            validation.issues.map((issue) => issue.message).join("\n"),
          );
        }
        if (invalidPhotoAnswerKeys(fields, validation.answers, view.form.id).length > 0) {
          throw new PublicEventRegistrationRejected(
            "REGISTRATION_INVALID",
            "Please upload your photo again.",
          );
        }

        const projection = projectRegistration(validation.answers);
        if (projection.fullName === "") {
          throw new PublicEventRegistrationRejected(
            "REGISTRATION_INVALID",
            "A full name is required.",
          );
        }

        // Duplicate detection against the event-level form, reusing the existing
        // existence oracle and the shared Phase 2.2 scoring engine.
        const { data: probeRows, error: probeError } = await supabase.rpc(
          "public_registration_probe",
          {
            _token: view.form.public_token,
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
        const decision = applyDuplicatePolicy("warn", report);

        const { data: receipt, error } = await supabase.rpc("public_submit_event_registration", {
          _slug: data.slug,
          // Event-only forms never carry a tournament, whatever the client sent.
          _tournament_ids: view.selection.mode === "none" ? [] : selection.tournamentIds,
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
          status: RegistrationStatus;
          confirmation_message: string | null;
          entries: EventRegistrationEntry[];
        };

        return {
          reference: row.reference,
          registrationToken: row.public_token,
          status: row.status,
          confirmationMessage: row.confirmation_message ?? view.form.confirmation_message,
          duplicateNotice:
            report.matches.length > 0
              ? "We found similar registrations. Yours was still submitted — the organizer will check for duplicates."
              : null,
          entries: row.entries ?? [],
        };
      },
    ),
  );

/** Status of an event-level registration, keyed by its own public token. */
export const getPublicEventRegistrationStatus = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => eventRegistrationTokenSchema.parse(data))
  .handler(async ({ data }): Promise<PublicEventRegistrationStatus> => {
    const supabase = anonClient();
    const { data: payload, error } = await supabase.rpc("public_event_registration_status", {
      _registration_token: data.token,
    });
    if (error) throw new Error(error.message);
    if (!payload) throw new PublicEventRegistrationNotFound(data.token);

    const row = payload as unknown as {
      registration_id: string;
      status: RegistrationStatus;
      full_name: string;
      reference: string;
      submitted_at: string;
      event: PublicEventRegistrationStatus["event"];
      entries: EventRegistrationEntry[];
    };

    return {
      registrationId: row.registration_id,
      status: row.status,
      fullName: row.full_name,
      reference: row.reference,
      submittedAt: row.submitted_at,
      event: row.event,
      entries: row.entries ?? [],
    };
  });

/**
 * Event context for a form token.
 *
 * The public registration page (`/register/{token}`) serves BOTH standalone
 * tournament forms and event-level forms. When the token belongs to an
 * event-level form, Step 1 must also ask which tournament(s) of the event the
 * participant is entering — using exactly the organizer configuration and the
 * existing `public_event_registration_form` read. Returns null for standalone
 * tournament forms, which keeps their flow untouched.
 */
export interface PublicEventFormContext {
  /**
   * Event slug, used by the existing event submit path. Null when the event row
   * itself is not publicly readable (for example a draft event): the fee is
   * still authoritative, but the event fan-out submit path is not available.
   */
  slug: string | null;
  tournaments: EventTournamentOption[];
  selection: TournamentSelectionConfig;
  /** The one event-level entry fee, or null when the event is free. */
  fee: PublicEventFee | null;
  couponEnabled: boolean;
}

export const getPublicEventContextForForm = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => eventFormTokenSchema.parse(data))
  .handler(async ({ data }): Promise<PublicEventFormContext | null> => {
    if (!process.env["SUPABASE_URL"] || !process.env["SUPABASE_PUBLISHABLE_KEY"]) return null;
    const supabase = anonClient();

    const { data: formRow, error: formError } = await supabase
      .from("registration_forms")
      .select(
        "id, event_id, tournament_id, tournament_selection, payment_entry_fee, payment_currency, coupon_enabled",
      )
      .eq("public_token", data.token)
      .maybeSingle();
    if (formError || !formRow) return null;

    const form = formRow as unknown as {
      event_id: string | null;
      tournament_id: string | null;
      tournament_selection: unknown;
      payment_entry_fee?: string | number | null;
      payment_currency?: string | null;
      coupon_enabled?: boolean;
    };
    const couponEnabled = form.coupon_enabled === true;
    // Standalone tournament form: no tournament selection and no event fee,
    // ever. Their pricing source stays exactly as it was.
    if (form.tournament_id !== null || form.event_id === null) return null;

    // The one authoritative event registration amount: the same
    // `registration_forms.payment_entry_fee` / `payment_currency` pair that
    // `public_payment_context` resolves for the payment screen. It is read
    // before anything else can fail, and is never dropped below — the event's
    // tournaments (or absence of them) have no bearing on it.
    const selection = normalizeTournamentSelection(form.tournament_selection);
    const fee = toEventFee(form.payment_entry_fee, form.payment_currency);

    const { data: eventRow } = await supabase
      .from("events")
      .select("slug")
      .eq("id", form.event_id)
      .maybeSingle();
    const slug = (eventRow as unknown as { slug: string | null } | null)?.slug ?? null;
    if (!slug) return { slug: null, tournaments: [], selection, fee, couponEnabled };

    const { data: payload, error } = await supabase.rpc("public_event_registration_form", {
      _slug: slug,
    });
    // The tournament list is optional context. When it cannot be read, the
    // event fee still stands; an event with zero tournaments behaves the same.
    if (error || !payload) return { slug, tournaments: [], selection, fee, couponEnabled };

    const view = decorate(payload as unknown as RawEventForm, selection, fee);
    return { slug, tournaments: view.tournaments, selection: view.selection, fee, couponEnabled };
  });
