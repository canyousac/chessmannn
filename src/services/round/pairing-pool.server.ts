// Phase 6.0 Sprint 5 — server-side resolution of the checked-in pairing pool.
//
// The client never supplies the list: `generateRound` calls this with
// the caller's RLS-scoped Supabase client, so tournament access, registration
// ownership, confirmation, payment eligibility, cancellation and attendance
// are all re-derived from the authoritative database state.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isPresent } from "@/lib/checkin/attendance";
import {
  resolvePairingPool,
  type PairingPool,
  type PoolRegistration,
} from "@/lib/checkin/pairing-pool";
import type { RegistrationStatus } from "@/services/registration/registration.types";

const POOL_COLUMNS =
  "id, player_id, status, source, registration_payments(status), registration_checkins(checked_in)";

interface RawPoolRow {
  id: string;
  player_id: string | null;
  status: RegistrationStatus;
  source?: string | null;
  registration_payments?: { status: string }[] | { status: string } | null;
  registration_checkins?: { checked_in: boolean }[] | { checked_in: boolean } | null;
}

function first<T>(value: T[] | T | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function toPoolRegistrations(rows: readonly RawPoolRow[]): PoolRegistration[] {
  return rows.map((raw) => ({
    registration_id: raw.id,
    player_id: raw.player_id,
    status: raw.status,
    payment_status: first(raw.registration_payments)?.status ?? null,
    checked_in: isPresent(first(raw.registration_checkins)),
  }));
}

export interface PairingPoolResult extends PairingPool {
  /**
   * `false` when the tournament has no registrations at all (players enrolled
   * directly, e.g. imported/list events). Attendance cannot gate a pool that
   * check-in never covered, so the existing enrolment pool is used unchanged.
   */
  usesCheckIn: boolean;
}

/** Reads the authoritative attendance state for a tournament's pairing pool. */
export async function loadPairingPool(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated Database generic is not exported here
  supabase: SupabaseClient<any, any, any>,
  tournamentId: string,
): Promise<PairingPoolResult> {
  const { data, error } = await supabase
    .from("registrations")
    .select(POOL_COLUMNS)
    .eq("tournament_id", tournamentId);
  if (error) throw new Error(error.message);

  const raw = (data ?? []) as unknown as RawPoolRow[];
  const rows = toPoolRegistrations(raw);
  // Attendance defaults to present, so gating is safe for every tournament
  // with registrations (public or organizer entries): only players explicitly
  // marked "Not checked in" leave the pool.
  const usesCheckIn = raw.length > 0;
  return { ...resolvePairingPool(rows), usesCheckIn };
}
