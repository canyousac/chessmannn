// Organizer-added players default to checked in.
//
// Attendance reads already treat a missing registration_checkins row as
// present (src/lib/checkin/attendance.ts isPresent), but surfaces that join
// the check-in table directly — the check-in activity timeline and the public
// check-in display (public_tournament_checkin_display inner-joins) — see
// nothing for such players, and "Mark not checked in" flows expect a row to
// undo against. Every enrollment write path therefore calls this once, right
// after the roster row (and its deferred organizer registration) exists, so a
// freshly added player is checked in by default everywhere.
//
// Best-effort by design: the present-by-default projection above means a
// failed write must never fail the enrollment itself.

type SupabaseClient = import("@supabase/supabase-js").SupabaseClient;

interface RegistrationRow {
  id: string;
  organization_id: string;
  player_id: string | null;
  registration_checkins?: { registration_id: string }[] | null;
}

export async function ensureDefaultCheckIn(
  supabase: SupabaseClient,
  tournamentId: string,
  playerIds: readonly string[],
  checkedInBy?: string | null,
): Promise<void> {
  const ids = [...new Set(playerIds)].filter(Boolean);
  if (ids.length === 0) return;

  try {
    const { data: regs, error } = await supabase
      .from("registrations")
      .select("id, organization_id, player_id, registration_checkins(registration_id)")
      .eq("tournament_id", tournamentId)
      .in("player_id", ids)
      .is("deleted_at", null);
    if (error) return;

    const pending = ((regs ?? []) as unknown as RegistrationRow[])
      .filter((r) => r.player_id && (r.registration_checkins ?? []).length === 0)
      .map((r) => ({
        registration_id: r.id,
        organization_id: r.organization_id,
        tournament_id: tournamentId,
        checked_in: true,
        checked_in_by: checkedInBy ?? null,
        method: "manual" as const,
      }));
    if (pending.length === 0) return;

    await supabase.from("registration_checkins").insert(pending);
  } catch {
    // Attendance still reads as present without the row; never block enrollment.
  }
}
