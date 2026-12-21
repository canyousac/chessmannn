// Phase 6.0 Sprint 2 — server-side scan resolution and attendance write.
//
// Server-only helpers so `checkin.functions.ts` stays a thin wrapper. Every
// query runs through the caller's RLS-scoped client: an organizer can only
// resolve passes for tournaments their organization owns. Registration,
// payment, notification and pairing tables are read-only here — the single
// write target is the additive `registration_checkins` table.

import type { SupabaseClient } from "@supabase/supabase-js";

import { isPresent, type CheckInMethod } from "@/lib/checkin/attendance";
import { undoError, type BulkCheckInResult, type UndoOutcome } from "@/lib/checkin/bulk";
import { parseCheckInQr } from "@/lib/checkin/qr";
import {
  evaluateScanCandidate,
  scanError,
  type ScanAttendance,
  type ScanCandidate,
  type ScanOutcome,
  type ScanPlayer,
} from "@/lib/checkin/scan";
import type {
  RegistrationJson,
  RegistrationStatus,
} from "@/services/registration/registration.types";

const SCAN_COLUMNS = [
  "id",
  "organization_id",
  "tournament_id",
  "full_name",
  "registration_number",
  "rating",
  "status",
  "answers",
  "public_token",
  "registration_payments(status)",
  "registration_checkins(checked_in, checked_in_at, checked_in_by, method)",
  "tournaments(name)",
].join(", ");

const METHODS: readonly string[] = ["manual", "qr", "kiosk", "import"];

interface ScanRow {
  id: string;
  organization_id: string;
  tournament_id: string | null;
  full_name: string;
  registration_number: string | null;
  rating: number | null;
  status: RegistrationStatus;
  answers: Record<string, RegistrationJson> | null;
  registration_payments?: { status: string }[] | { status: string } | null;
  registration_checkins?: RawCheckIn[] | RawCheckIn | null;
  tournaments?: { name: string }[] | { name: string } | null;
}

interface RawCheckIn {
  checked_in: boolean;
  checked_in_at: string | null;
  checked_in_by: string | null;
  method: string | null;
}

function first<T>(value: T[] | T | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function categoryOf(answers: Record<string, RegistrationJson> | null | undefined): string | null {
  for (const key of ["category", "age_category"]) {
    const value = answers?.[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

function toMethod(value: string | null | undefined): CheckInMethod | null {
  return typeof value === "string" && METHODS.includes(value) ? (value as CheckInMethod) : null;
}

function toPlayer(row: ScanRow, paymentStatus: string | null): ScanPlayer {
  return {
    registration_id: row.id,
    full_name: row.full_name,
    registration_number: row.registration_number,
    tournament_name: first(row.tournaments)?.name ?? null,
    category: categoryOf(row.answers),
    rating: row.rating,
    payment_status: paymentStatus,
    status: row.status,
  };
}

function toAttendance(checkin: RawCheckIn | null, userId: string): ScanAttendance | null {
  if (!checkin) return null;
  return {
    checked_in_at: checkin.checked_in_at,
    checked_in_by_self: checkin.checked_in_by === userId,
    method: toMethod(checkin.method),
  };
}

async function loadRowByToken(supabase: SupabaseClient, token: string): Promise<ScanRow | null> {
  const { data, error } = await supabase
    .from("registrations")
    .select(SCAN_COLUMNS)
    .eq("public_token", token)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as ScanRow | null) ?? null;
}

async function loadRowById(supabase: SupabaseClient, id: string): Promise<ScanRow | null> {
  const { data, error } = await supabase
    .from("registrations")
    .select(SCAN_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as ScanRow | null) ?? null;
}

/**
 * Phase 6.0 Sprint 4 — one query for a whole bulk batch. Loading 500 selected
 * registrations individually would be an N+1 against the roster we already
 * paid for; `in (...)` keeps a 1000-player tournament to a single round trip.
 */
async function loadRowsByIds(supabase: SupabaseClient, ids: readonly string[]): Promise<ScanRow[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from("registrations")
    .select(SCAN_COLUMNS)
    .in("id", ids as string[]);
  if (error) throw new Error(error.message);
  return (data as unknown as ScanRow[] | null) ?? [];
}

function toCandidate(row: ScanRow, userId: string): ScanCandidate {
  const checkin = first(row.registration_checkins);
  const paymentStatus = first(row.registration_payments)?.status ?? null;
  return {
    player: toPlayer(row, paymentStatus),
    tournament_id: row.tournament_id,
    payment_status: paymentStatus,
    attendance: toAttendance(checkin, userId),
    checked_in: isPresent(checkin),
  };
}

/** Validates a scanned payload against a tournament. Never writes. */
export async function resolveScan(
  supabase: SupabaseClient,
  input: { tournament_id: string; payload: string },
  userId: string,
): Promise<ScanOutcome> {
  const token = parseCheckInQr(input.payload);
  if (token === null) return scanError("invalid_qr");

  const row = await loadRowByToken(supabase, token);
  if (!row) return scanError("unknown_token");

  return evaluateScanCandidate(toCandidate(row, userId), input.tournament_id);
}

/**
 * Phase 6.0 Sprint 3 — validates a registration picked from the roster.
 * Identical to `resolveScan` minus the QR decode step: the same candidate is
 * fed to the same `evaluateScanCandidate` pipeline, so manual check-in can
 * never bypass a rule QR enforces. Never writes.
 */
export async function resolveRegistration(
  supabase: SupabaseClient,
  input: { tournament_id: string; registration_id: string },
  userId: string,
): Promise<ScanOutcome> {
  const row = await loadRowById(supabase, input.registration_id);
  if (!row) return scanError("unknown_token");

  return evaluateScanCandidate(toCandidate(row, userId), input.tournament_id);
}

/**
 * Marks attendance after the organizer confirms. Re-runs every validation rule
 * server-side, so a stale preview can never force an ineligible check-in.
 */
export async function performCheckIn(
  supabase: SupabaseClient,
  input: { tournament_id: string; registration_id: string; method: CheckInMethod },
  userId: string,
): Promise<ScanOutcome> {
  const row = await loadRowById(supabase, input.registration_id);
  if (!row) return scanError("unknown_token");

  const candidate = toCandidate(row, userId);
  const outcome = evaluateScanCandidate(candidate, input.tournament_id);
  if (outcome.kind !== "ready") return outcome;

  const checkedInAt = new Date().toISOString();
  const { error } = await supabase.from("registration_checkins").upsert(
    {
      registration_id: row.id,
      organization_id: row.organization_id,
      tournament_id: row.tournament_id,
      checked_in: true,
      checked_in_at: checkedInAt,
      checked_in_by: userId,
      method: input.method,
    },
    { onConflict: "registration_id" },
  );
  if (error) throw new Error(error.message);

  return {
    kind: "already_checked_in",
    player: candidate.player,
    attendance: { checked_in_at: checkedInAt, checked_in_by_self: true, method: input.method },
  };
}

/**
 * Phase 6.0 Sprint 4 — bulk attendance write.
 *
 * Every selected registration is validated *individually* through the same
 * `evaluateScanCandidate` pipeline QR and manual check-in use; only the rows
 * that come back `ready` are written, in one batched upsert. Mixed results are
 * normal and reported per registration rather than aborting the batch.
 */
export async function performBulkCheckIn(
  supabase: SupabaseClient,
  input: { tournament_id: string; registration_ids: string[]; method: CheckInMethod },
  userId: string,
): Promise<BulkCheckInResult[]> {
  const rows = await loadRowsByIds(supabase, input.registration_ids);
  const byId = new Map(rows.map((row) => [row.id, row]));

  const results: BulkCheckInResult[] = [];
  const writes: Record<string, unknown>[] = [];
  const checkedInAt = new Date().toISOString();

  for (const id of input.registration_ids) {
    const row = byId.get(id);
    if (!row) {
      results.push({
        registration_id: id,
        full_name: "Unknown registration",
        status: "skipped",
        reason: "unknown_token",
        method: null,
      });
      continue;
    }

    const candidate = toCandidate(row, userId);
    const outcome = evaluateScanCandidate(candidate, input.tournament_id);

    if (outcome.kind === "ready") {
      writes.push({
        registration_id: row.id,
        organization_id: row.organization_id,
        tournament_id: row.tournament_id,
        checked_in: true,
        checked_in_at: checkedInAt,
        checked_in_by: userId,
        method: input.method,
      });
      results.push({
        registration_id: row.id,
        full_name: row.full_name,
        status: "checked_in",
        reason: null,
        method: input.method,
      });
      continue;
    }

    if (outcome.kind === "already_checked_in") {
      results.push({
        registration_id: row.id,
        full_name: row.full_name,
        status: "already_checked_in",
        reason: "already_checked_in",
        method: outcome.attendance.method,
      });
      continue;
    }

    results.push({
      registration_id: row.id,
      full_name: row.full_name,
      status: "skipped",
      reason: outcome.reason,
      method: null,
    });
  }

  if (writes.length > 0) {
    const { error } = await supabase
      .from("registration_checkins")
      .upsert(writes, { onConflict: "registration_id" });
    if (error) throw new Error(error.message);
  }

  return results;
}

/**
 * Phase 6.0 Sprint 4 — reverses an attendance mark. The audit row is kept
 * (never deleted) so the timeline retains who checked the player in and when;
 * only `checked_in` flips back to false.
 */
export async function undoCheckIn(
  supabase: SupabaseClient,
  input: { tournament_id: string; registration_id: string },
  userId: string,
): Promise<UndoOutcome> {
  const row = await loadRowById(supabase, input.registration_id);
  if (!row) return undoError("unknown_token");
  if (row.tournament_id !== input.tournament_id) return undoError("wrong_tournament");

  const candidate = toCandidate(row, userId);
  // Upsert: players are present by default, so a first "Not checked in" mark
  // creates the explicit-absence record.
  const { error } = await supabase.from("registration_checkins").upsert(
    {
      registration_id: row.id,
      organization_id: row.organization_id,
      tournament_id: row.tournament_id,
      checked_in: false,
      checked_in_by: userId,
      method: "manual",
    },
    { onConflict: "registration_id" },
  );
  if (error) throw new Error(error.message);

  return { kind: "undone", player: candidate.player, undone_at: new Date().toISOString() };
}
