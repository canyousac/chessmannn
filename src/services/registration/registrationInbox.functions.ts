// Phase 2.5 — the organizer registration inbox read/write path (ADR-0027 §8).
//
// Everything domain-shaped is delegated:
//   query clamping   → normalizeInboxQuery
//   badges/priority  → decorateRows
//   capacity         → summarizeCapacity → resolveCapacity
//   waiting list     → deriveWaitlistView → resolveWaitlist
//   duplicates       → duplicateReportFromEvents (Phase 2.4 stored the report)
//   transitions      → the SQL mirror of the Phase 2.2 status machine
//   validation       → validateRegistrationAnswers
// Reads are paginated in the database; the full registration table is never
// loaded. Writes go through the plpgsql functions so approval, enrolment, audit
// and waiting-list promotion share one transaction.

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeFields, type NormalizedField } from "@/lib/registration/fieldRegistry";
import {
  decorateRows,
  deriveWaitlistView,
  duplicateReportFromEvents,
  buildTimeline,
  normalizeInboxQuery,
  searchPattern,
  summarizeCapacity,
  SEARCH_COLUMNS,
  type CapacitySummary,
  type DecoratedInboxRow,
  type InboxCounts,
  type InboxRow,
  type StoredDuplicateReport,
  type TimelineItem,
} from "@/lib/registration/inbox";
import { projectRegistration } from "@/lib/registration/submission";
import { validateRegistrationAnswers } from "@/lib/registration/validation";

import {
  bulkDeleteSchema,
  bulkReviewSchema,
  inboxQuerySchema,
  registrationIdSchema,
  reviewSchema,
  updateAnswersSchema,
} from "./registrationInbox.schema";
import type {
  RegistrationEventRow,
  RegistrationFormFieldRow,
  RegistrationJson,
  RegistrationRow,
} from "./registration.types";

const ROW_COLUMNS =
  "id, sequence, registration_number, full_name, email, phone, status, source, rating, federation, answers, submitted_at, reviewed_at, updated_at, duplicate_score, duplicate_confidence, edit_count, parent_registration_id, registration_payments(id, status, method, provider, amount, currency)";

const DETAIL_COLUMNS = `${ROW_COLUMNS}, organization_id, form_id, form_version, tournament_id, event_id, normalized_name, dob, external_id, player_id, tournament_player_id, reviewed_by, review_note, public_token, created_at, parent_registration_id`;

const RPC_ERRORS: Readonly<Record<string, string>> = {
  REGISTRATION_NOT_FOUND: "This registration is no longer available.",
  REGISTRATION_TRANSITION_INVALID: "That status change is not allowed for this registration.",
  REGISTRATION_REASON_REQUIRED: "A rejection reason is required.",
  REGISTRATION_NOT_EDITABLE: "Only registrations awaiting a decision can be edited.",
  REGISTRATION_INVALID: "The registration could not be saved.",
};

function rpcError(message: string): Error {
  for (const code of Object.keys(RPC_ERRORS)) {
    if (message.includes(code)) return new Error(RPC_ERRORS[code]!);
  }
  return new Error(message);
}

interface RawRegistrationPayment {
  id?: string | null;
  status: string;
  method?: string | null;
  provider?: string | null;
  amount?: string | number | null;
  currency?: string | null;
}

interface RawRow {
  id: string;
  sequence: number;
  registration_number: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  status: InboxRow["status"];
  source: InboxRow["source"];
  rating: number | null;
  federation: string | null;
  answers: Record<string, RegistrationJson>;
  submitted_at: string;
  reviewed_at: string | null;
  updated_at: string;
  duplicate_score: number | null;
  duplicate_confidence: InboxRow["duplicate_confidence"];
  edit_count: number;
  parent_registration_id: string | null;
  registration_payments?: RawRegistrationPayment[] | RawRegistrationPayment | null;
}

function paymentOf(raw: RawRow): RawRegistrationPayment | null {
  const value = raw.registration_payments;
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function paymentStatusOf(raw: RawRow): string | null {
  return paymentOf(raw)?.status ?? null;
}

/**
 * Phase 7.4 — the detail panel must distinguish a gateway payment from a
 * manual UPI/QR one. Additive projection only; registration status is
 * untouched and never mixed with payment status.
 */
async function loadTournamentName(
  supabase: SupabaseClient,
  tournamentId: string | null,
): Promise<string | null> {
  if (!tournamentId) return null;
  const { data } = await supabase
    .from("tournaments")
    .select("name")
    .eq("id", tournamentId)
    .maybeSingle();
  return (data as { name?: string } | null)?.name ?? null;
}

/** Read-only: the parent event registration and ITS payment facts. */
async function loadEntryParent(
  supabase: SupabaseClient,
  parentId: string | null,
): Promise<EntryParent | null> {
  if (!parentId) return null;
  const { data, error } = await supabase
    .from("registrations")
    .select(ROW_COLUMNS)
    .eq("id", parentId)
    .maybeSingle();
  if (error || !data) return null;
  const raw = data as unknown as RawRow & {
    id: string;
    registration_number: string | null;
    status: string;
  };
  return {
    id: raw.id,
    registration_number: raw.registration_number,
    status: raw.status,
    ...paymentFactsOf(raw),
  };
}

function paymentFactsOf(raw: RawRow): RegistrationPaymentFacts {
  const payment = paymentOf(raw);
  const amount = payment?.amount;
  const numeric = amount === null || amount === undefined ? null : Number(amount);
  return {
    payment_id: payment?.id ?? null,
    payment_status: payment?.status ?? null,
    payment_method: payment?.method ?? null,
    payment_provider: payment?.provider ?? null,
    payment_amount: numeric !== null && Number.isFinite(numeric) ? numeric : null,
    payment_currency: payment?.currency ?? null,
  };
}

function clubOf(answers: Record<string, RegistrationJson> | null | undefined): string | null {
  const value = answers?.["club"];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function toInboxRow(raw: RawRow, waitlistPosition: number | null): InboxRow {
  return {
    id: raw.id,
    sequence: Number(raw.sequence),
    registration_number: raw.registration_number,
    full_name: raw.full_name,
    email: raw.email,
    phone: raw.phone,
    status: raw.status,
    source: raw.source,
    rating: raw.rating,
    federation: raw.federation,
    club: clubOf(raw.answers),
    submitted_at: raw.submitted_at,
    reviewed_at: raw.reviewed_at,
    updated_at: raw.updated_at,
    duplicate_score: raw.duplicate_score,
    duplicate_confidence: raw.duplicate_confidence,
    edited: raw.edit_count > 0,
    waitlist_position: waitlistPosition,
    payment_status: paymentStatusOf(raw),
    parent_registration_id: raw.parent_registration_id ?? null,
  };
}

export interface RegistrationPaymentFacts {
  /** Identifier of the existing payment row, used to open the payment review. */
  payment_id: string | null;
  payment_status: string | null;
  payment_method: string | null;
  payment_provider: string | null;
  payment_amount: number | null;
  payment_currency: string | null;
}

interface StatsPayload {
  capacity: number | null;
  waitlist_enabled: boolean | null;
  counts: InboxCounts & { duplicates: number };
}

const EMPTY_STATS: StatsPayload = {
  capacity: null,
  waitlist_enabled: true,
  counts: { pending: 0, approved: 0, waitlisted: 0, rejected: 0, duplicates: 0, total: 0 },
};

async function loadStats(supabase: SupabaseClient, tournamentId: string): Promise<StatsPayload> {
  const { data, error } = await supabase.rpc("organizer_registration_stats", {
    _tournament_id: tournamentId,
  });
  if (error) throw new Error(error.message);
  return (data as StatsPayload | null) ?? EMPTY_STATS;
}

interface WaitlistOrderRow {
  id: string;
  sequence: number;
  status: InboxRow["status"];
}

async function loadWaitlistView(
  supabase: SupabaseClient,
  tournamentId: string,
  capacity: number | null,
  waitlistEnabled: boolean,
) {
  const { data, error } = await supabase.rpc("organizer_waitlist_order", {
    _tournament_id: tournamentId,
  });
  if (error) throw new Error(error.message);
  const entries = ((data ?? []) as WaitlistOrderRow[]).map((row) => ({
    id: row.id,
    sequence: Number(row.sequence),
    status: row.status,
  }));
  return deriveWaitlistView(entries, capacity, waitlistEnabled);
}

export interface RegistrationInboxPage {
  rows: readonly DecoratedInboxRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: InboxCounts & { duplicates: number };
  capacity: CapacitySummary;
  /** Waitlisted ids a released seat can absorb right now. */
  promotionCandidates: readonly string[];
}

/**
 * One page of registrations. Search, filtering, sorting and pagination all run
 * in the database — the client never receives rows it did not ask for.
 */
export const listRegistrationInbox = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => inboxQuerySchema.parse(data))
  .handler(async ({ data, context }): Promise<RegistrationInboxPage> => {
    const query = normalizeInboxQuery(data);
    const stats = await loadStats(context.supabase, data.tournament_id);
    const waitlistEnabled = stats.waitlist_enabled ?? true;
    const waitlist = await loadWaitlistView(
      context.supabase,
      data.tournament_id,
      stats.capacity,
      waitlistEnabled,
    );

    let builder = context.supabase
      .from("registrations")
      .select(ROW_COLUMNS, { count: "exact" })
      .eq("tournament_id", data.tournament_id)
      .neq("source", "organizer")
      .is("deleted_at", null)
      .in("status", query.statuses as string[]);

    if (query.q !== "") {
      const pattern = searchPattern(query.q);
      builder = builder.or(SEARCH_COLUMNS.map((column) => `${column}.ilike.${pattern}`).join(","));
    }
    if (query.sources.length > 0) builder = builder.in("source", query.sources as string[]);
    if (query.club !== null) {
      builder = builder.filter("answers->>club", "ilike", searchPattern(query.club));
    }
    if (query.federation !== null) {
      builder = builder.ilike("federation", searchPattern(query.federation));
    }
    if (query.ratingMin !== null) builder = builder.gte("rating", query.ratingMin);
    if (query.ratingMax !== null) builder = builder.lte("rating", query.ratingMax);
    if (query.submittedFrom !== null) builder = builder.gte("submitted_at", query.submittedFrom);
    if (query.submittedTo !== null) builder = builder.lte("submitted_at", query.submittedTo);
    if (query.duplicatesOnly) builder = builder.gt("duplicate_score", 0);
    if (query.minDuplicateScore !== null) {
      builder = builder.gte("duplicate_score", query.minDuplicateScore);
    }

    const ascending = query.direction === "asc";
    builder = builder
      .order(query.sort, { ascending, nullsFirst: false })
      .order("sequence", { ascending: true })
      .range(query.offset, query.offset + query.pageSize - 1);

    const { data: rows, error, count } = await builder;
    if (error) throw new Error(error.message);

    const inboxRows = ((rows ?? []) as RawRow[]).map((row) =>
      toInboxRow(row, waitlist.positions.get(row.id) ?? null),
    );

    return {
      rows: decorateRows(inboxRows),
      total: count ?? inboxRows.length,
      page: query.page,
      pageSize: query.pageSize,
      counts: stats.counts,
      capacity: summarizeCapacity({
        counts: stats.counts,
        capacity: stats.capacity,
        waitlistEnabled,
      }),
      promotionCandidates: Object.freeze([...waitlist.promotionCandidates]),
    };
  });

export interface RegistrationDetail {
  registration: RegistrationRow & { edit_count: number } & RegistrationPaymentFacts;
  fields: readonly NormalizedField[];
  timeline: readonly TimelineItem[];
  duplicate: StoredDuplicateReport | null;
  waitlistPosition: number | null;
  isPromotionCandidate: boolean;
  capacity: CapacitySummary;
  club: string | null;
  /** Tournament this entry is for (null for event-level parent rows). */
  tournamentName?: string | null;
  /**
   * Parent event registration for a tournament entry. The parent owns the
   * payment; the entry review resolves the payment through it.
   */
  parent?: EntryParent | null;
}

export interface EntryParent extends RegistrationPaymentFacts {
  id: string;
  registration_number: string | null;
  status: string;
}

/** Everything the side panel renders, in one round trip. */
export const getRegistrationDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => registrationIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<RegistrationDetail> => {
    const { data: row, error } = await context.supabase
      .from("registrations")
      .select(DETAIL_COLUMNS)
      .eq("id", data.registration_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error(RPC_ERRORS["REGISTRATION_NOT_FOUND"]!);
    const raw = row as unknown as RawRow & RegistrationRow & { edit_count: number };
    const registration = { ...raw, ...paymentFactsOf(raw) };

    const [eventsResult, fieldsResult] = await Promise.all([
      context.supabase
        .from("registration_events")
        .select(
          "id, registration_id, organization_id, event_type, from_status, to_status, actor_id, payload, created_at",
        )
        .eq("registration_id", registration.id)
        .order("created_at", { ascending: true }),
      context.supabase
        .from("registration_form_fields")
        .select("field_key, label, field_type, is_required, is_system, help_text, position, config")
        .eq("form_id", registration.form_id)
        .order("position", { ascending: true }),
    ]);
    if (eventsResult.error) throw new Error(eventsResult.error.message);
    if (fieldsResult.error) throw new Error(fieldsResult.error.message);

    const events = (eventsResult.data ?? []) as RegistrationEventRow[];
    const fieldRows = (fieldsResult.data ?? []) as Pick<
      RegistrationFormFieldRow,
      | "field_key"
      | "label"
      | "field_type"
      | "is_required"
      | "is_system"
      | "help_text"
      | "position"
      | "config"
    >[];

    const fields = normalizeFields(
      fieldRows.map((field) => ({
        key: field.field_key,
        label: field.label,
        type: field.field_type,
        required: field.is_required,
        system: field.is_system,
        helpText: field.help_text,
        position: field.position,
        config: field.config as never,
      })),
    );

    const stats = registration.tournament_id
      ? await loadStats(context.supabase, registration.tournament_id)
      : EMPTY_STATS;
    const waitlistEnabled = stats.waitlist_enabled ?? true;
    const waitlist = registration.tournament_id
      ? await loadWaitlistView(
          context.supabase,
          registration.tournament_id,
          stats.capacity,
          waitlistEnabled,
        )
      : null;

    return {
      registration,
      fields,
      timeline: buildTimeline(events),
      duplicate: duplicateReportFromEvents(events),
      waitlistPosition: waitlist?.positions.get(registration.id) ?? null,
      isPromotionCandidate: waitlist?.promotionCandidates.has(registration.id) ?? false,
      capacity: summarizeCapacity({
        counts: stats.counts,
        capacity: stats.capacity,
        waitlistEnabled,
      }),
      club: clubOf(registration.answers),
      tournamentName: await loadTournamentName(context.supabase, registration.tournament_id),
      parent: await loadEntryParent(
        context.supabase,
        (raw as unknown as { parent_registration_id?: string | null }).parent_registration_id ??
          null,
      ),
    };
  });

export interface ReviewResult {
  registrationId: string;
  toStatus: string;
  promoted: number;
}

async function review(
  supabase: SupabaseClient,
  registrationId: string,
  toStatus: string,
  note: string | null,
): Promise<ReviewResult> {
  const { data, error } = await supabase.rpc("organizer_review_registration", {
    _registration_id: registrationId,
    _to_status: toStatus,
    _note: note,
  });
  if (error) throw rpcError(error.message);
  const payload = (data ?? {}) as { promoted?: number };
  return { registrationId, toStatus, promoted: payload.promoted ?? 0 };
}

/**
 * The single status-change entry point. Approval creates the player, enrols the
 * tournament player, records the audit event and re-resolves capacity inside one
 * transaction; freeing a seat promotes the next waitlisted entry automatically.
 */
export const reviewRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => reviewSchema.parse(data))
  .handler(({ data, context }) =>
    review(context.supabase, data.registration_id, data.to_status, data.note),
  );

export interface BulkReviewResult {
  succeeded: readonly string[];
  failed: readonly { id: string; message: string }[];
  promoted: number;
}

/** Sequential so each transition sees the capacity left by the previous one. */
export const bulkReviewRegistrations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => bulkReviewSchema.parse(data))
  .handler(async ({ data, context }): Promise<BulkReviewResult> => {
    const succeeded: string[] = [];
    const failed: { id: string; message: string }[] = [];
    let promoted = 0;

    for (const id of data.registration_ids) {
      try {
        const result = await review(context.supabase, id, data.to_status, data.note);
        succeeded.push(id);
        promoted += result.promoted;
      } catch (error) {
        failed.push({ id, message: error instanceof Error ? error.message : "Failed" });
      }
    }
    return { succeeded, failed, promoted };
  });

/** Soft delete only — the audit trail and any later payment record survive. */
export const softDeleteRegistrations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => bulkDeleteSchema.parse(data))
  .handler(async ({ data, context }): Promise<BulkReviewResult> => {
    const succeeded: string[] = [];
    const failed: { id: string; message: string }[] = [];
    let promoted = 0;

    for (const id of data.registration_ids) {
      const { data: payload, error } = await context.supabase.rpc(
        "organizer_soft_delete_registration",
        { _registration_id: id },
      );
      if (error) {
        failed.push({ id, message: rpcError(error.message).message });
        continue;
      }
      succeeded.push(id);
      promoted += ((payload ?? {}) as { promoted?: number }).promoted ?? 0;
    }
    return { succeeded, failed, promoted };
  });

export interface UpdateAnswersResult {
  registrationId: string;
  editCount: number;
}

/**
 * Edits answers before a decision is recorded. Validation is the shared
 * compiler — the same one the public form and the builder preview use — so an
 * organizer edit can never produce a payload the engine would reject.
 */
export const updateRegistrationAnswers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateAnswersSchema.parse(data))
  .handler(async ({ data, context }): Promise<UpdateAnswersResult> => {
    const { data: row, error } = await context.supabase
      .from("registrations")
      .select("id, form_id, status, answers")
      .eq("id", data.registration_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error(RPC_ERRORS["REGISTRATION_NOT_FOUND"]!);
    const current = row as unknown as {
      form_id: string;
      answers: Record<string, RegistrationJson>;
    };

    const { data: fieldRows, error: fieldError } = await context.supabase
      .from("registration_form_fields")
      .select("field_key, label, field_type, is_required, is_system, help_text, position, config")
      .eq("form_id", current.form_id)
      .order("position", { ascending: true });
    if (fieldError) throw new Error(fieldError.message);

    const fields = normalizeFields(
      ((fieldRows ?? []) as RegistrationFormFieldRow[]).map((field) => ({
        key: field.field_key,
        label: field.label,
        type: field.field_type,
        required: field.is_required,
        system: field.is_system,
        helpText: field.help_text,
        position: field.position,
        config: field.config as never,
      })),
    );

    const validation = validateRegistrationAnswers(fields, data.answers);
    if (!validation.ok) {
      throw new Error(validation.issues.map((issue) => issue.message).join("\n"));
    }

    const projection = projectRegistration(validation.answers);
    if (projection.fullName === "") throw new Error("A full name is required.");

    const changed = Object.keys(validation.answers).filter(
      (key) =>
        JSON.stringify(validation.answers[key] ?? null) !==
        JSON.stringify(current.answers[key] ?? null),
    );

    const { data: payload, error: rpcErr } = await context.supabase.rpc(
      "organizer_update_registration",
      {
        _registration_id: data.registration_id,
        _answers: validation.answers as unknown as Record<string, RegistrationJson>,
        _full_name: projection.fullName,
        _normalized_name: projection.normalizedName,
        _email: projection.email,
        _phone: projection.phone,
        _dob: projection.dob,
        _rating: projection.rating,
        _federation: projection.federation,
        _changed_keys: changed,
      },
    );
    if (rpcErr) throw rpcError(rpcErr.message);

    return {
      registrationId: data.registration_id,
      editCount: ((payload ?? {}) as { edit_count?: number }).edit_count ?? 0,
    };
  });
