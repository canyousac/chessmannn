// Registration Center directory read path.
//
// One authenticated read that lists the organization's registration-enabled
// tournaments with their existing registration counts and verified payment
// totals. Reuses the existing tables, RLS and organization scoping — no new
// data model and no duplicated workflow logic.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import type { RegistrationDirectoryRow } from "@/lib/registration/directory";
import type { RegistrationFormStatus } from "./registration.types";

interface DirectoryTournamentRow {
  id: string;
  name: string;
  slug: string;
  event_id: string | null;
}

export const listRegistrationDirectory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RegistrationDirectoryRow[]> => {
    const org = await getCurrentOrganization(context);

    // NOTE: tournaments are fetched separately, never embedded from
    // registration_forms. PostgREST sees more than one path between
    // registration_forms and tournaments (the direct
    // registration_forms.tournament_id FK plus the many-to-many implied by
    // registrations, which references both tables), so an embed is ambiguous.
    const { data: forms, error: formsError } = await context.supabase
      .from("registration_forms")
      .select("id, tournament_id, status")
      .eq("organization_id", org.id)
      .not("tournament_id", "is", null);
    if (formsError) throw new Error(formsError.message);

    const tournamentIds = (forms ?? [])
      .map((row) => row.tournament_id as string | null)
      .filter((id): id is string => Boolean(id));
    if (tournamentIds.length === 0) return [];

    const { data: tournamentRows, error: tournamentError } = await context.supabase
      .from("tournaments")
      .select("id, name, slug, event_id")
      .in("id", tournamentIds);
    if (tournamentError) throw new Error(tournamentError.message);
    const tournaments = new Map<string, DirectoryTournamentRow>(
      ((tournamentRows ?? []) as DirectoryTournamentRow[]).map((row) => [row.id, row]),
    );

    const eventIds = [
      ...new Set(
        [...tournaments.values()]
          .map((row) => row.event_id)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const events = new Map<string, { name: string; slug: string }>();
    if (eventIds.length > 0) {
      const { data: eventRows, error: eventError } = await context.supabase
        .from("events")
        .select("id, name, slug")
        .in("id", eventIds);
      if (eventError) throw new Error(eventError.message);
      for (const row of (eventRows ?? []) as { id: string; name: string; slug: string }[]) {
        events.set(row.id, { name: row.name, slug: row.slug });
      }
    }

    const { data: registrations, error: regError } = await context.supabase
      .from("registrations")
      .select("tournament_id, status")
      .in("tournament_id", tournamentIds)
      .neq("source", "organizer")
      .is("deleted_at", null);
    if (regError) throw new Error(regError.message);

    const { data: payments, error: payError } = await context.supabase
      .from("registration_payments")
      .select("tournament_id, status, amount, currency")
      .in("tournament_id", tournamentIds);
    if (payError) throw new Error(payError.message);

    const counts = new Map<string, { total: number; pending: number }>();
    for (const row of registrations ?? []) {
      const id = row.tournament_id as string;
      const entry = counts.get(id) ?? { total: 0, pending: 0 };
      entry.total += 1;
      if (row.status === "pending" || row.status === "payment_pending") entry.pending += 1;
      counts.set(id, entry);
    }

    const money = new Map<string, { collected: number; currency: string }>();
    for (const row of payments ?? []) {
      const id = row.tournament_id as string | null;
      if (!id) continue;
      const entry = money.get(id) ?? { collected: 0, currency: "INR" };
      entry.currency = (row.currency as string) ?? entry.currency;
      if (row.status === "approved") entry.collected += Number(row.amount ?? 0);
      money.set(id, entry);
    }

    return (forms ?? [])
      .map((row) => {
        const id = row.tournament_id as string;
        const tournament = tournaments.get(id);
        const joinedEvent = tournament?.event_id ? events.get(tournament.event_id) : undefined;
        const count = counts.get(id) ?? { total: 0, pending: 0 };
        const paid = money.get(id) ?? { collected: 0, currency: "INR" };
        return {
          tournament_id: id,
          tournament_name: tournament?.name ?? "Tournament",
          slug: tournament?.slug ?? "",
          form_status: row.status as RegistrationFormStatus,
          registrations: count.total,
          pending: count.pending,
          collected: paid.collected,
          currency: paid.currency,
          event_id: tournament?.event_id ?? null,
          event_name: joinedEvent?.name ?? null,
          event_slug: joinedEvent?.slug ?? null,
        } satisfies RegistrationDirectoryRow;
      })

      .sort((a, b) => a.tournament_name.localeCompare(b.tournament_name));
  });
