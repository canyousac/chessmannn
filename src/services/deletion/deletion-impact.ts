/**
 * Real dependency counts for permanent deletion, read through the caller's own
 * (RLS-scoped) Supabase client. Nothing here is hardcoded and nothing here
 * deletes: these reads only feed the confirmation dialog so the organizer sees
 * the true scope before typing `DELETE`.
 *
 * Cascade shape, taken from db/migrations (not guessed):
 *   tournaments      -> rounds -> pairings -> results        (ON DELETE CASCADE)
 *   tournaments      -> tournament_players, check-ins        (CASCADE; players RESTRICT)
 *   tournaments      -> registration_forms, registrations    (CASCADE)
 *   registrations    -> registration_payments                (CASCADE)
 *   registration_forms <- registrations.form_id              (RESTRICT — delete rows first)
 *   events           -> registration_forms, registrations    (CASCADE)
 *   events           <- tournaments.event_id                 (SET NULL — deleted explicitly)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { EMPTY_DELETION_IMPACT, type DeletionImpact } from "@/lib/deletion/permanent-delete";

type Client = SupabaseClient;

/** Loose alias: these helpers address tables generically, not per-schema. */
type AnyClient = { from: Client["from"] };

async function countIn(
  supabase: AnyClient,
  table: string,
  column: string,
  values: readonly string[],
): Promise<number> {
  if (values.length === 0) return 0;
  const { count, error } = await supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .in(column, values as string[]);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

async function idsIn(
  supabase: AnyClient,
  table: string,
  column: string,
  values: readonly string[],
): Promise<string[]> {
  if (values.length === 0) return [];
  const { data, error } = await supabase
    .from(table)
    .select("id")
    .in(column, values as string[]);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string }[]).map((row) => row.id);
}

/**
 * Payment ids reachable from a set of registrations, plus payments pinned
 * directly to the tournaments being deleted (`registration_payments.tournament_id`).
 * Ids are unioned rather than summed so a payment is never counted twice.
 */
async function paymentIds(
  supabase: AnyClient,
  registrationIds: readonly string[],
  tournamentIds: readonly string[],
): Promise<Set<string>> {
  const [viaRegistration, viaTournament] = await Promise.all([
    idsIn(supabase, "registration_payments", "registration_id", registrationIds),
    idsIn(supabase, "registration_payments", "tournament_id", tournamentIds),
  ]);
  return new Set([...viaRegistration, ...viaTournament]);
}

/** Scope of deleting the given tournaments (no event-level rows). */
export async function tournamentDeletionImpact(
  supabase: Client,
  tournamentIds: readonly string[],
): Promise<DeletionImpact> {
  const client = supabase as unknown as AnyClient;
  if (tournamentIds.length === 0) return { ...EMPTY_DELETION_IMPACT };

  const [roundIds, registrationIds, registrationForms] = await Promise.all([
    idsIn(client, "rounds", "tournament_id", tournamentIds),
    idsIn(client, "registrations", "tournament_id", tournamentIds),
    countIn(client, "registration_forms", "tournament_id", tournamentIds),
  ]);
  const [pairings, payments] = await Promise.all([
    countIn(client, "pairings", "round_id", roundIds),
    paymentIds(client, registrationIds, tournamentIds),
  ]);

  return {
    tournaments: tournamentIds.length,
    rounds: roundIds.length,
    pairings,
    registrationForms,
    registrations: registrationIds.length,
    payments: payments.size,
  };
}

/** Scope of deleting an event: its tournaments plus its event-level registration data. */
export async function eventDeletionImpact(
  supabase: Client,
  eventId: string,
  tournamentIds: readonly string[],
): Promise<DeletionImpact> {
  const client = supabase as unknown as AnyClient;
  const [sections, eventRegistrationIds, eventForms] = await Promise.all([
    tournamentDeletionImpact(supabase, tournamentIds),
    idsIn(client, "registrations", "event_id", [eventId]),
    countIn(client, "registration_forms", "event_id", [eventId]),
  ]);
  const eventPayments = await paymentIds(client, eventRegistrationIds, []);

  return {
    tournaments: tournamentIds.length,
    rounds: sections.rounds,
    pairings: sections.pairings,
    registrationForms: sections.registrationForms + eventForms,
    registrations: sections.registrations + eventRegistrationIds.length,
    payments: sections.payments + eventPayments.size,
  };
}

/** Scope of deleting one registration form: its submissions and their payments. */
export async function registrationFormDeletionImpact(
  supabase: Client,
  formId: string,
): Promise<DeletionImpact> {
  const client = supabase as unknown as AnyClient;
  const registrationIds = await idsIn(client, "registrations", "form_id", [formId]);
  const payments = await paymentIds(client, registrationIds, []);
  return {
    ...EMPTY_DELETION_IMPACT,
    registrationForms: 1,
    registrations: registrationIds.length,
    payments: payments.size,
  };
}
