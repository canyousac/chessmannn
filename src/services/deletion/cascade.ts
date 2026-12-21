/**
 * Ordered cascade deletion for permanent deletes.
 *
 * The order follows the real foreign keys in db/migrations. Dependent rows that
 * the database already cascades (rounds, pairings, results, check-ins,
 * tournament_players, playoff data, registration_payments) are removed by the
 * database itself; only the `ON DELETE RESTRICT` edge
 * (`registrations.form_id -> registration_forms`) needs an explicit,
 * correctly-ordered delete here.
 *
 * Deletes run leaf-first and fail fast, so a failure can only ever leave the
 * parent row in place — never a half-deleted parent with orphaned children.
 * The parent row is the last thing removed, which is what makes a retry safe.
 *
 * Never deleted at any point: `players`, `club_members`, player avatars. Their
 * participation rows reference players with `ON DELETE RESTRICT`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient;

/** Loose alias: these helpers address tables generically, not per-schema. */
type AnyClient = { from: Client["from"] };

async function deleteIn(
  supabase: AnyClient,
  table: string,
  column: string,
  values: readonly string[],
): Promise<void> {
  if (values.length === 0) return;
  const { error } = await supabase
    .from(table)
    .delete()
    .in(column, values as string[]);
  if (error) throw new Error(error.message);
}

/**
 * Removes the registration data scoped to the given tournaments: submissions
 * first (payments cascade from them), then the tournament-owned forms.
 */
export async function deleteTournamentRegistrationData(
  supabase: Client,
  tournamentIds: readonly string[],
): Promise<void> {
  const client = supabase as unknown as AnyClient;
  await deleteIn(client, "registrations", "tournament_id", tournamentIds);
  await deleteIn(client, "registration_forms", "tournament_id", tournamentIds);
}

/**
 * Permanently deletes tournaments and everything scoped to them. Rounds,
 * pairings, results, check-ins, enrolments and playoff data cascade from the
 * tournament row.
 */
export async function deleteTournamentsCascade(
  supabase: Client,
  tournamentIds: readonly string[],
): Promise<void> {
  if (tournamentIds.length === 0) return;
  await deleteTournamentRegistrationData(supabase, tournamentIds);
  await deleteIn(supabase as unknown as AnyClient, "tournaments", "id", tournamentIds);
}

/** Submissions of a registration form; their payment records cascade. */
export async function deleteRegistrationsOfForms(
  supabase: Client,
  formIds: readonly string[],
): Promise<void> {
  await deleteIn(supabase as unknown as AnyClient, "registrations", "form_id", formIds);
}

/** Event-level registration data (forms and submissions attached to the event). */
export async function deleteEventRegistrationData(
  supabase: Client,
  eventId: string,
): Promise<void> {
  const client = supabase as unknown as AnyClient;
  await deleteIn(client, "registrations", "event_id", [eventId]);
  await deleteIn(client, "registration_forms", "event_id", [eventId]);
}
