import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  authorizeEnrollmentOperation,
  authorizeTournamentOperation,
} from "@/services/academy/operation-guard";
import type { PlayerType } from "@/integrations/supabase/types";

export interface EnrolledPlayer {
  id: string;
  tournament_id: string;
  player_id: string;
  seed: number | null;
  is_active: boolean;
  withdrawn_round: number | null;
  has_received_bye: boolean;
  num_black_games: number;
  /**
   * Registration number for THIS tournament only (read verbatim from the
   * registrations row — never generated client-side). Null when the player was
   * added to the roster directly rather than through registration, or when a
   * number has not been issued yet.
   */
  registration_number: string | null;
  player: {
    id: string;
    name: string;
    rating: number;
    federation: string | null;
    club_id: string | null;
    club_name: string | null;
    player_type: PlayerType;
    external_id: string | null;
    avatar_slug: string | null;
    gender: string | null;
    dob: string | null;
    phone: string | null;
    email: string | null;
    archived_at: string | null;
  };
}

const tournamentIdSchema = z.object({ tournament_id: z.guid() });

const PLAYER_COLUMNS =
  "id, name, rating, federation, club_id, player_type, external_id, avatar_slug, gender, dob, phone, email, archived_at, clubs!club_id(name)";

interface RawRow {
  id: string;
  tournament_id: string;
  player_id: string;
  seed: number | null;
  is_active: boolean;
  withdrawn_round: number | null;
  has_received_bye: boolean;
  num_black_games: number;
  player:
    (Omit<EnrolledPlayer["player"], "club_name"> & { clubs?: { name: string } | null }) | null;
}

export const listEnrollments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<EnrolledPlayer[]> => {
    await authorizeTournamentOperation(context, data.tournament_id, "players.read");
    // The roster and the registration numbers are independent reads scoped to
    // the same tournament, so they are fetched together rather than in series.
    const [{ data: rows, error }, { data: regs, error: regErr }] = await Promise.all([
      context.supabase
        .from("tournament_players")
        .select(
          `id, tournament_id, player_id, seed, is_active, withdrawn_round, has_received_bye, num_black_games, player:players(${PLAYER_COLUMNS})`,
        )
        .eq("tournament_id", data.tournament_id)
        .order("seed", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true }),
      // Registration numbers are tournament-scoped: only registrations
      // belonging to THIS tournament are read, and RLS keeps that to the
      // caller's org.
      context.supabase
        .from("registrations")
        .select("player_id, registration_number, submitted_at")
        .eq("tournament_id", data.tournament_id)
        .not("registration_number", "is", null)
        .order("submitted_at", { ascending: false }),
    ]);
    if (error) throw new Error(error.message);
    if (regErr) throw new Error(regErr.message);

    const raw = (rows ?? []) as unknown as RawRow[];

    const numbers = new Map<string, string>();
    for (const reg of (regs ?? []) as {
      player_id: string | null;
      registration_number: string | null;
    }[]) {
      if (reg.player_id && reg.registration_number && !numbers.has(reg.player_id)) {
        numbers.set(reg.player_id, reg.registration_number);
      }
    }

    return raw.map((row) => {
      const { clubs, ...player } = row.player ?? ({} as NonNullable<RawRow["player"]>);
      return {
        ...row,
        registration_number: numbers.get(row.player_id) ?? null,
        player: { ...player, club_name: clubs?.name ?? null },
      } as EnrolledPlayer;
    });
  });

const enrollSchema = z.object({
  tournament_id: z.guid(),
  player_ids: z.array(z.guid()).min(1).max(500),
});

export const enrollPlayers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => enrollSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeTournamentOperation(context, data.tournament_id, "players.enroll");
    const rows = data.player_ids.map((player_id) => ({
      tournament_id: data.tournament_id,
      player_id,
    }));
    const { error, count } = await context.supabase.from("tournament_players").upsert(rows, {
      onConflict: "tournament_id,player_id",
      ignoreDuplicates: true,
      count: "exact",
    });
    if (error) throw new Error(error.message);
    return { inserted: count ?? 0 };
  });

const unenrollSchema = z.object({ id: z.guid() });

export const unenrollPlayer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => unenrollSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeEnrollmentOperation(context, data.id, "players.unenroll");
    // Deleting an enrollment with games would drop the player from standings
    // and orphan opponents' results, so history forces withdrawal instead.
    const enrollment = await loadEnrollment(context.supabase, data.id);
    const rounds = await loadPlayerRounds(
      context.supabase,
      enrollment.tournament_id,
      enrollment.player_id,
    );
    const { canRemoveEnrollment, REMOVE_WITH_HISTORY_MESSAGE } =
      await import("@/lib/tournaments/withdrawal");
    if (!canRemoveEnrollment(rounds.filter((r) => r.player_paired).length)) {
      throw new Error(REMOVE_WITH_HISTORY_MESSAGE);
    }
    const { error } = await context.supabase.from("tournament_players").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

const seedSchema = z.object({
  id: z.guid(),
  seed: z.number().int().min(1).nullable(),
});

export const updateEnrollmentSeed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => seedSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeEnrollmentOperation(context, data.id, "players.seed");
    const { error } = await context.supabase
      .from("tournament_players")
      .update({ seed: data.seed })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ---------------------------------------------------------------------------
// FIDE-style withdrawal. Never deletes history; see src/lib/tournaments/withdrawal.ts.

interface RawHistoryRound {
  round_number: number;
  status: import("@/services/round/rounds.schema").RoundStatus;
  published_at: string | null;
  pairings: Array<{
    is_bye?: boolean;
    white_player_id: string | null;
    black_player_id: string | null;
    results: { result_code: string }[] | { result_code: string } | null;
  }> | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated Database generic is not exported here
type AnySupabase = import("@supabase/supabase-js").SupabaseClient<any, any, any>;

async function loadPlayerRounds(supabase: AnySupabase, tournamentId: string, playerId: string) {
  const { data, error } = await supabase
    .from("rounds")
    .select(
      "round_number, status, published_at, pairings(is_bye, white_player_id, black_player_id, results(result_code))",
    )
    .eq("tournament_id", tournamentId)
    .order("round_number", { ascending: true });
  if (error) throw new Error(error.message);
  const { toWithdrawalRounds } = await import("@/lib/tournaments/withdrawal");
  return toWithdrawalRounds((data ?? []) as unknown as RawHistoryRound[], playerId);
}

async function loadEnrollment(supabase: AnySupabase, id: string) {
  const { data, error } = await supabase
    .from("tournament_players")
    .select("id, tournament_id, player_id, is_active, withdrawn_round")
    .eq("id", id)
    .single();
  if (error) throw new Error(error.message);
  return data as {
    id: string;
    tournament_id: string;
    player_id: string;
    is_active: boolean;
    withdrawn_round: number | null;
  };
}

const withdrawSchema = z.object({
  id: z.guid(),
  acknowledge_paired_round: z.boolean().optional(),
});

export const withdrawPlayer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => withdrawSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeEnrollmentOperation(context, data.id, "players.withdraw");
    const { planWithdrawal } = await import("@/lib/tournaments/withdrawal");
    const enrollment = await loadEnrollment(context.supabase, data.id);
    const rounds = await loadPlayerRounds(
      context.supabase,
      enrollment.tournament_id,
      enrollment.player_id,
    );
    const plan = planWithdrawal(enrollment, rounds, {
      acknowledgePairedRound: data.acknowledge_paired_round,
    });
    if (plan.kind !== "withdraw") return plan;

    // Conditional on is_active so a repeated or concurrent request is a no-op.
    const { data: updated, error } = await context.supabase
      .from("tournament_players")
      .update({ is_active: false, withdrawn_round: plan.effectiveRound })
      .eq("id", data.id)
      .eq("is_active", true)
      .select("withdrawn_round");
    if (error) throw new Error(error.message);
    if (!updated || updated.length === 0) {
      const current = await loadEnrollment(context.supabase, data.id);
      return { kind: "already_withdrawn" as const, withdrawnRound: current.withdrawn_round };
    }
    return plan;
  });

/** Correction path: undo a withdrawal so the player can be paired again. */
export const reinstatePlayer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => unenrollSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeEnrollmentOperation(context, data.id, "players.withdraw");
    const { error } = await context.supabase
      .from("tournament_players")
      .update({ is_active: true, withdrawn_round: null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
