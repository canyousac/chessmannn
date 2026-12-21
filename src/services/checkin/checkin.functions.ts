// Phase 6.0 Sprint 1 — tournament check-in reads.
//
// Thin wrapper: the row shape and every derivation live in
// `src/lib/checkin/attendance.ts`. This module only fetches. It reuses the
// existing registrations + registration_payments data layer and joins the new
// additive `registration_checkins` table; no registration logic is duplicated
// and no registration row is written here.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import { recordAuditEvent } from "@/services/academy/audit.server";
import type { AttendanceRow } from "@/lib/checkin/attendance";

import type { BulkCheckInResult, UndoOutcome } from "@/lib/checkin/bulk";
import type { ScanOutcome } from "@/lib/checkin/scan";

import {
  performBulkCheckIn,
  performCheckIn,
  resolveRegistration,
  resolveScan,
  undoCheckIn,
} from "./checkin.scan.server";
import {
  bulkCheckInSchema,
  checkInQuerySchema,
  confirmCheckInSchema,
  registrationCheckInSchema,
  scanCheckInSchema,
  undoCheckInSchema,
} from "./checkin.schema";
import { toAttendanceRows, type RawCheckInRow } from "./checkin.mapper";

const CHECK_IN_COLUMNS = [
  "id",
  "player_id",
  "full_name",
  "registration_number",
  "email",
  "phone",
  "rating",
  "external_id",
  "status",
  "answers",
  "submitted_at",
  "registration_payments(status)",
  "registration_checkins(checked_in, checked_in_at, checked_in_by, method)",
].join(", ");

/** Every registrant of a tournament with their attendance state. */
export const listTournamentCheckins = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => checkInQuerySchema.parse(data))
  .handler(async ({ data, context }): Promise<AttendanceRow[]> => {
    await authorizeTournamentOperation(context, data.tournament_id, "checkin.read");
    const { data: rows, error } = await context.supabase
      .from("registrations")
      .select(CHECK_IN_COLUMNS)
      .eq("tournament_id", data.tournament_id)
      .order("full_name", { ascending: true });

    if (error) throw new Error(error.message);
    return toAttendanceRows((rows ?? []) as unknown as RawCheckInRow[]);
  });

/**
 * Phase 6.0 Sprint 2 — validates a scanned QR payload for this tournament.
 * Read-only: it never marks attendance, so the organizer always confirms.
 */
export const validateCheckInScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scanCheckInSchema.parse(data))
  .handler(async ({ data, context }): Promise<ScanOutcome> => {
    await authorizeTournamentOperation(context, data.tournament_id, "checkin.validate");
    return resolveScan(context.supabase, data, context.userId);
  });

/** Marks attendance after the organizer confirms the previewed player. */
export const confirmCheckIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => confirmCheckInSchema.parse(data))
  .handler(async ({ data, context }): Promise<ScanOutcome> => {
    const { membership } = await authorizeTournamentOperation(
      context,
      data.tournament_id,
      "checkin.mark",
    );
    const outcome = await performCheckIn(context.supabase, data, context.userId);
    // Only successful state changes are audited; a rejected scan is not an event.
    if (outcome.kind === "ready") {
      await recordAuditEvent(context.supabase, {
        organizationId: membership.academyId,
        action: "checkin_marked",
        targetTournamentId: data.tournament_id,
        targetType: "registration",
        targetId: outcome.player.registration_id,
        metadata: { player: outcome.player.full_name },
      });
    }
    return outcome;
  });

/**
 * Phase 6.0 Sprint 3 — validates a registration selected from the roster so
 * manual check-in can show the *same* confirmation card as QR. Read-only.
 */
export const validateCheckInRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => registrationCheckInSchema.parse(data))
  .handler(async ({ data, context }): Promise<ScanOutcome> => {
    await authorizeTournamentOperation(context, data.tournament_id, "checkin.validate");
    return resolveRegistration(context.supabase, data, context.userId);
  });

/**
 * Phase 6.0 Sprint 4 — checks in a batch of registrations. Each one is
 * re-validated individually server-side; partial success is reported per row.
 */
export const bulkCheckIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => bulkCheckInSchema.parse(data))
  .handler(async ({ data, context }): Promise<BulkCheckInResult[]> => {
    const { membership } = await authorizeTournamentOperation(
      context,
      data.tournament_id,
      "checkin.bulk",
    );
    const results = await performBulkCheckIn(context.supabase, data, context.userId);
    const checkedIn = results.filter((row) => row.status === "checked_in").length;
    if (checkedIn > 0) {
      await recordAuditEvent(context.supabase, {
        organizationId: membership.academyId,
        action: "checkin_bulk",
        targetTournamentId: data.tournament_id,
        metadata: {
          requested: results.length,
          checked_in: checkedIn,
          failed: results.length - checkedIn,
        },
      });
    }
    return results;
  });

/** Phase 6.0 Sprint 4 — reverses an attendance mark, keeping the audit row. */
export const undoTournamentCheckIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => undoCheckInSchema.parse(data))
  .handler(async ({ data, context }): Promise<UndoOutcome> => {
    const { membership } = await authorizeTournamentOperation(
      context,
      data.tournament_id,
      "checkin.undo",
    );
    const outcome = await undoCheckIn(context.supabase, data, context.userId);
    if (outcome.kind === "undone") {
      await recordAuditEvent(context.supabase, {
        organizationId: membership.academyId,
        action: "checkin_undone",
        targetTournamentId: data.tournament_id,
        targetType: "registration",
        targetId: outcome.player.registration_id,
        metadata: { player: outcome.player.full_name },
      });
    }
    return outcome;
  });
