// Event-wide player pool: read, assign and move.
//
// No new storage. Reads stored tournament_players + event-level registrations;
// writes go through the same tournament_players table and per-tournament
// authorization the section Players tab uses. Registrations, payments and
// player records are never deleted or recreated here.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import { serverError } from "@/lib/server-error";
import {
  buildEventPlayerPool,
  decideMove,
  MOVE_REASON_MESSAGES,
  type EventPoolPlayer,
  type PoolEnrollment,
  type PoolEventRegistration,
} from "@/lib/events/event-player-pool";

type Ctx = Parameters<typeof authorizeTournamentOperation>[0];

async function loadEventSections(ctx: Ctx, eventId: string): Promise<string[]> {
  const { data, error } = await ctx.supabase
    .from("tournaments")
    .select("id")
    .eq("event_id", eventId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string }[]).map((r) => r.id);
}

interface RawEnrollment {
  id: string;
  tournament_id: string;
  player_id: string;
  player: {
    name: string;
    rating: number | null;
    federation: string | null;
    external_id: string | null;
    avatar_slug: string | null;
  } | null;
}

export const listEventPlayerPool = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ event_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<EventPoolPlayer[]> => {
    const sectionIds = await loadEventSections(context, data.event_id);
    // Every section must pass the same read gate the per-section tab uses.
    await Promise.all(
      sectionIds.map((id) => authorizeTournamentOperation(context, id, "players.read")),
    );

    const [enr, regs, nums] = await Promise.all([
      sectionIds.length
        ? context.supabase
            .from("tournament_players")
            .select(
              "id, tournament_id, player_id, player:players(name, rating, federation, external_id, avatar_slug)",
            )
            .in("tournament_id", sectionIds)
        : Promise.resolve({ data: [], error: null }),
      context.supabase
        .from("registrations")
        .select("id, player_id, full_name, rating, federation, registration_number, status")
        .eq("event_id", data.event_id)
        .is("tournament_id", null)
        .is("parent_registration_id", null)
        .is("deleted_at", null)
        .not("status", "in", "(rejected,cancelled,withdrawn)")
        .limit(2000),
      sectionIds.length
        ? context.supabase
            .from("registrations")
            .select("player_id, tournament_id, registration_number")
            .in("tournament_id", sectionIds)
            .not("registration_number", "is", null)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (enr.error) throw new Error(enr.error.message);
    if (regs.error) throw new Error(regs.error.message);
    if (nums.error) throw new Error(nums.error.message);

    const numberOf = new Map<string, string>();
    for (const n of (nums.data ?? []) as {
      player_id: string | null;
      tournament_id: string;
      registration_number: string;
    }[]) {
      if (n.player_id) numberOf.set(`${n.tournament_id}:${n.player_id}`, n.registration_number);
    }

    const enrollments: PoolEnrollment[] = ((enr.data ?? []) as unknown as RawEnrollment[]).map(
      (r) => ({
        enrollment_id: r.id,
        tournament_id: r.tournament_id,
        player_id: r.player_id,
        name: r.player?.name ?? "Unknown player",
        rating: r.player?.rating ?? null,
        federation: r.player?.federation ?? null,
        external_id: r.player?.external_id ?? null,
        avatar_slug: r.player?.avatar_slug ?? null,
        registration_number: numberOf.get(`${r.tournament_id}:${r.player_id}`) ?? null,
      }),
    );
    const eventRegs: PoolEventRegistration[] = (
      (regs.data ?? []) as {
        id: string;
        player_id: string | null;
        full_name: string;
        rating: number | null;
        federation: string | null;
        registration_number: string | null;
        status: string;
      }[]
    ).map((r) => ({ ...r, registration_id: r.id }));

    return buildEventPlayerPool(enrollments, eventRegs, sectionIds);
  });

export const assignEventPlayers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        event_id: z.string().uuid(),
        tournament_id: z.string().uuid(),
        player_ids: z.array(z.string().uuid()).min(1).max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const sectionIds = await loadEventSections(context, data.event_id);
    if (!sectionIds.includes(data.tournament_id))
      throw serverError("That tournament does not belong to this event.", 400);
    await authorizeTournamentOperation(context, data.tournament_id, "players.enroll");
    const rows = data.player_ids.map((player_id) => ({
      tournament_id: data.tournament_id,
      player_id,
    }));
    // ignoreDuplicates: a player already in the section is left untouched.
    const { error, count } = await context.supabase.from("tournament_players").upsert(rows, {
      onConflict: "tournament_id,player_id",
      ignoreDuplicates: true,
      count: "exact",
    });
    if (error) throw new Error(error.message);
    return { inserted: count ?? 0 };
  });

export const moveEventPlayer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        event_id: z.string().uuid(),
        player_id: z.string().uuid(),
        from_tournament_id: z.string().uuid(),
        to_tournament_id: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const sectionIds = await loadEventSections(context, data.event_id);
    await Promise.all([
      authorizeTournamentOperation(context, data.from_tournament_id, "players.unenroll"),
      authorizeTournamentOperation(context, data.to_tournament_id, "players.enroll"),
    ]);

    const [{ data: target }, { data: source }, { data: rounds }] = await Promise.all([
      context.supabase
        .from("tournament_players")
        .select("id")
        .eq("tournament_id", data.to_tournament_id)
        .eq("player_id", data.player_id)
        .maybeSingle(),
      context.supabase
        .from("tournament_players")
        .select("id")
        .eq("tournament_id", data.from_tournament_id)
        .eq("player_id", data.player_id)
        .maybeSingle(),
      context.supabase.from("rounds").select("id").eq("tournament_id", data.from_tournament_id),
    ]);
    if (!source) throw serverError("The player is not in the source tournament.", 404);

    const roundIds = ((rounds ?? []) as { id: string }[]).map((r) => r.id);
    let pairingCount = 0;
    if (roundIds.length) {
      const { count, error } = await context.supabase
        .from("pairings")
        .select("id", { count: "exact", head: true })
        .in("round_id", roundIds)
        .or(`white_player_id.eq.${data.player_id},black_player_id.eq.${data.player_id}`);
      if (error) throw new Error(error.message);
      pairingCount = count ?? 0;
    }

    const decision = decideMove({
      fromTournamentId: data.from_tournament_id,
      toTournamentId: data.to_tournament_id,
      eventSectionIds: sectionIds,
      targetAlreadyEnrolled: Boolean(target),
      sourcePairingCount: pairingCount,
    });
    if (!decision.ok) throw serverError(MOVE_REASON_MESSAGES[decision.reason], 409);

    // Add to destination first so a failure never leaves the player in neither.
    const ins = await context.supabase
      .from("tournament_players")
      .insert({ tournament_id: data.to_tournament_id, player_id: data.player_id });
    if (ins.error) throw new Error(ins.error.message);
    const del = await context.supabase
      .from("tournament_players")
      .delete()
      .eq("id", (source as { id: string }).id);
    if (del.error) throw new Error(del.error.message);
    return { ok: true as const };
  });

/**
 * Takes a player out of one tournament of the event while every other
 * tournament entry stays. Refused once the player has been paired there, so
 * recorded results are never orphaned.
 */
export const removeEventPlayer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        event_id: z.string().uuid(),
        player_id: z.string().uuid(),
        tournament_id: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const sectionIds = await loadEventSections(context, data.event_id);
    if (!sectionIds.includes(data.tournament_id))
      throw serverError("That tournament does not belong to this event.", 400);
    await authorizeTournamentOperation(context, data.tournament_id, "players.unenroll");

    const { data: rounds } = await context.supabase
      .from("rounds")
      .select("id")
      .eq("tournament_id", data.tournament_id);
    const roundIds = ((rounds ?? []) as { id: string }[]).map((r) => r.id);
    if (roundIds.length) {
      const { count, error } = await context.supabase
        .from("pairings")
        .select("id", { count: "exact", head: true })
        .in("round_id", roundIds)
        .or(`white_player_id.eq.${data.player_id},black_player_id.eq.${data.player_id}`);
      if (error) throw new Error(error.message);
      if ((count ?? 0) > 0)
        throw serverError(
          "This player has already been paired in this tournament. Withdraw them there instead so results stay intact.",
          409,
        );
    }

    const { error } = await context.supabase
      .from("tournament_players")
      .delete()
      .eq("tournament_id", data.tournament_id)
      .eq("player_id", data.player_id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

/**
 * Adds players to the event only (no tournament). Stored as approved
 * organizer entries with tournament_id NULL, so they appear as unassigned in
 * the event player pool and never on any tournament roster.
 */
export const addEventLevelPlayers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        event_id: z.string().uuid(),
        player_ids: z.array(z.string().uuid()).min(1).max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: event, error: eventError } = await context.supabase
      .from("events")
      .select("id, organization_id")
      .eq("id", data.event_id)
      .maybeSingle();
    if (eventError) throw new Error(eventError.message);
    if (!event) throw serverError("Event not found.", 404);
    const sectionIds = await loadEventSections(context, data.event_id);
    if (sectionIds[0]) {
      await authorizeTournamentOperation(context, sectionIds[0], "players.enroll");
    }

    const [{ data: players, error: pErr }, { data: existing, error: xErr }] = await Promise.all([
      context.supabase.from("players").select("id, name, rating").in("id", data.player_ids),
      context.supabase
        .from("registrations")
        .select("player_id")
        .eq("event_id", data.event_id)
        .is("tournament_id", null)
        .is("deleted_at", null)
        .in("player_id", data.player_ids),
    ]);
    if (pErr) throw new Error(pErr.message);
    if (xErr) throw new Error(xErr.message);
    const have = new Set(
      ((existing ?? []) as { player_id: string | null }[]).map((r) => r.player_id),
    );
    const orgId = (event as { organization_id: string }).organization_id;
    const now = new Date().toISOString();
    const rows = ((players ?? []) as { id: string; name: string; rating: number | null }[])
      .filter((p) => !have.has(p.id))
      .map((p) => ({
        organization_id: orgId,
        event_id: data.event_id,
        tournament_id: null,
        form_id: null,
        form_version: null,
        status: "approved" as const,
        source: "organizer" as const,
        full_name: p.name.slice(0, 120),
        normalized_name: p.name.trim().replace(/\s+/g, " ").toLowerCase(),
        rating: p.rating !== null && p.rating >= 0 && p.rating <= 4000 ? p.rating : null,
        player_id: p.id,
        reviewed_by: context.userId,
        reviewed_at: now,
        public_token: crypto.randomUUID().replace(/-/g, ""),
      }));
    if (rows.length) {
      const { error } = await context.supabase.from("registrations").insert(rows as never);
      if (error) throw new Error(error.message);
    }
    return { added: rows.length };
  });
