// Event Registration Center read path (Phase 2).
//
// Aggregates the EXISTING per-tournament registration and payment records of an
// event's sections. No new data model, no duplicated workflow logic: reads go
// through the authenticated (RLS-scoped) client and every number is summed by
// the pure helpers in src/lib/registration/eventCenter.ts.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  countRegistrationStatuses,
  groupEventSubmissions,
  summarizeEventCenter,
  type EventCenterRecentRegistration,
  type EventCenterSubmission,
  type EventCenterTotals,
  type EventCenterTournament,
} from "@/lib/registration/eventCenter";
import type { RegistrationFormStatus, RegistrationStatus } from "./registration.types";

export interface EventRegistrationCenterSnapshot {
  event: { id: string; name: string; slug: string; status: string };
  tournaments: EventCenterTournament[];
  totals: EventCenterTotals;
  recent: EventCenterRecentRegistration[];
  /** Event-level submissions (Phase 3), grouped by their parent registration. */
  submissions: EventCenterSubmission[];
}

export const getEventRegistrationCenter = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { event_id: string }) => ({ event_id: String(data.event_id) }))
  .handler(async ({ data, context }): Promise<EventRegistrationCenterSnapshot> => {
    const { data: eventRow, error: eventError } = await context.supabase
      .from("events")
      .select("id, name, slug, status")
      .eq("id", data.event_id)
      .single();
    if (eventError) throw new Error(eventError.message);
    const event = eventRow as { id: string; name: string; slug: string; status: string };

    const { data: sections, error: sectionError } = await context.supabase
      .from("tournaments")
      .select("id, name, slug, registration_code")
      .eq("event_id", event.id)
      .order("created_at", { ascending: true });
    if (sectionError) throw new Error(sectionError.message);

    const sectionRows = (sections ?? []) as {
      id: string;
      name: string;
      slug: string;
      registration_code: string | null;
    }[];
    const ids = sectionRows.map((row) => row.id);
    if (ids.length === 0) {
      return {
        event,
        tournaments: [],
        totals: summarizeEventCenter([]),
        recent: [],
        submissions: [],
      };
    }

    const [forms, settings, registrations, payments] = await Promise.all([
      context.supabase
        .from("registration_forms")
        .select("tournament_id, status, capacity")
        .in("tournament_id", ids),
      context.supabase
        .from("tournament_payment_settings")
        .select("tournament_id, entry_fee, currency")
        .in("tournament_id", ids),
      context.supabase
        .from("registrations")
        .select(
          "id, tournament_id, full_name, registration_number, status, submitted_at, parent_registration_id, registration_payments(status)",
        )
        .in("tournament_id", ids)
        .neq("source", "organizer")
        .is("deleted_at", null)
        .order("submitted_at", { ascending: false }),
      context.supabase
        .from("registration_payments")
        .select("tournament_id, status, amount, currency")
        .in("tournament_id", ids),
    ]);
    for (const result of [forms, settings, registrations, payments]) {
      if (result.error) throw new Error(result.error.message);
    }

    const formByTournament = new Map<
      string,
      { status: RegistrationFormStatus; capacity: number | null }
    >();
    for (const row of (forms.data ?? []) as {
      tournament_id: string | null;
      status: RegistrationFormStatus;
      capacity: number | null;
    }[]) {
      if (row.tournament_id) {
        formByTournament.set(row.tournament_id, { status: row.status, capacity: row.capacity });
      }
    }

    const feeByTournament = new Map<string, { entry_fee: number; currency: string }>();
    for (const row of (settings.data ?? []) as {
      tournament_id: string;
      entry_fee: number | string;
      currency: string;
    }[]) {
      feeByTournament.set(row.tournament_id, {
        entry_fee: Number(row.entry_fee ?? 0),
        currency: row.currency ?? "INR",
      });
    }

    const registrationRows = (registrations.data ?? []) as {
      id: string;
      tournament_id: string;
      full_name: string;
      registration_number: string | null;
      status: RegistrationStatus;
      submitted_at: string;
      parent_registration_id: string | null;
      registration_payments?: { status: string }[] | { status: string } | null;
    }[];

    const statusesByTournament = new Map<string, RegistrationStatus[]>();
    for (const row of registrationRows) {
      const list = statusesByTournament.get(row.tournament_id) ?? [];
      list.push(row.status);
      statusesByTournament.set(row.tournament_id, list);
    }

    const collectedByTournament = new Map<string, { collected: number; currency: string }>();
    for (const row of (payments.data ?? []) as {
      tournament_id: string | null;
      status: string;
      amount: number | string | null;
      currency: string | null;
    }[]) {
      if (!row.tournament_id) continue;
      const entry = collectedByTournament.get(row.tournament_id) ?? {
        collected: 0,
        currency: "INR",
      };
      entry.currency = row.currency ?? entry.currency;
      // Existing payment rule: only approved payments count as collected.
      if (row.status === "approved") entry.collected += Number(row.amount ?? 0);
      collectedByTournament.set(row.tournament_id, entry);
    }

    const tournaments: EventCenterTournament[] = sectionRows
      .filter((row) => formByTournament.has(row.id))
      .map((row) => {
        const form = formByTournament.get(row.id)!;
        const fee = feeByTournament.get(row.id);
        const money = collectedByTournament.get(row.id);
        return {
          tournament_id: row.id,
          name: row.name,
          slug: row.slug,
          category: row.registration_code,
          form_status: form.status,
          capacity: form.capacity,
          entry_fee: fee?.entry_fee ?? 0,
          currency: money?.currency ?? fee?.currency ?? "INR",
          collected: money?.collected ?? 0,
          ...countRegistrationStatuses(statusesByTournament.get(row.id) ?? []),
        } satisfies EventCenterTournament;
      });

    const nameById = new Map(sectionRows.map((row) => [row.id, row]));
    const decorated = registrationRows.map((row) => {
      const section = nameById.get(row.tournament_id);
      const payment = row.registration_payments;
      return {
        id: row.id,
        full_name: row.full_name,
        tournament_id: row.tournament_id,
        tournament_name: section?.name ?? "Tournament",
        tournament_slug: section?.slug ?? "",
        registration_number: row.registration_number,
        status: row.status,
        payment_status: Array.isArray(payment)
          ? (payment[0]?.status ?? null)
          : (payment?.status ?? null),
        submitted_at: row.submitted_at,
        parent_registration_id: row.parent_registration_id ?? null,
      };
    });

    const recent: EventCenterRecentRegistration[] = decorated.slice(0, 10);
    const submissions = groupEventSubmissions(decorated).slice(0, 20);

    return { event, tournaments, totals: summarizeEventCenter(tournaments), recent, submissions };
  });
