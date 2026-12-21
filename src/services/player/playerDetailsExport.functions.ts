import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import { authorizeEventAccess } from "@/services/events/events.functions";
import { serverError } from "@/lib/server-error";
import {
  buildPlayerDetailsSheet,
  type CollectedField,
  type CollectedPlayer,
  type CollectedRegistration,
} from "@/lib/export/player-details";
import type { RegistrationJson } from "@/services/registration/registration.types";

interface ExportRegistration extends CollectedRegistration {
  id: string;
  player_id: string | null;
  parent_registration_id: string | null;
  full_name: string;
  phone: string | null;
  email: string | null;
  dob: string | null;
  rating: number | null;
  federation: string | null;
  external_id: string | null;
  player: (CollectedPlayer & { clubs?: { name: string } | null }) | null;
}

const PLAYER_COLUMNS =
  "name, rating, gender, dob, phone, email, federation, external_id, clubs!club_id(name)";
const REGISTRATION_COLUMNS = `id, player_id, parent_registration_id, form_id, full_name, phone, email, dob, rating, federation, external_id, answers, player:players(${PLAYER_COLUMNS})`;

export const getPlayerDetailsExport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        scope: z.enum(["event", "tournament"]),
        id: z.string().uuid(),
        selected: z
          .array(z.union([z.string().uuid(), z.string().regex(/^reg:[0-9a-f-]{36}$/i)]))
          .min(1)
          .max(10000),
      })
      .refine(
        (input) =>
          input.scope === "event" || input.selected.every((key) => !key.startsWith("reg:")),
        "Tournament exports require player IDs",
      )
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: target, error: targetError } = await context.supabase
      .from(data.scope === "event" ? "events" : "tournaments")
      .select(data.scope === "event" ? "name, organization_id" : "name, organization_id, event_id")
      .eq("id", data.id)
      .maybeSingle();
    if (targetError) throw new Error(targetError.message);
    if (!target) throw serverError("Not found", 404);
    const targetRow = target as unknown as {
      name: string;
      organization_id: string;
      event_id?: string | null;
    };
    const eventId = data.scope === "event" ? data.id : targetRow.event_id;
    let tournamentIds = [data.id];
    if (data.scope === "event") {
      await authorizeEventAccess(context, {
        id: data.id,
        organization_id: targetRow.organization_id,
      });
      const sections = await context.supabase
        .from("tournaments")
        .select("id")
        .eq("event_id", data.id);
      if (sections.error) throw new Error(sections.error.message);
      tournamentIds = (sections.data ?? []).map((section) => section.id);
    }
    await Promise.all(
      tournamentIds.map((id) => authorizeTournamentOperation(context, id, "players.read")),
    );

    const players = new Map<
      string,
      { player: CollectedPlayer; registrations: CollectedRegistration[] }
    >();
    const registrations: ExportRegistration[] = [];
    // Bound every read, while supporting selections spanning multiple pages.
    for (let start = 0; start < data.selected.length; start += 200) {
      const selected = data.selected.slice(start, start + 200);
      const playerIds = selected.filter((key) => !key.startsWith("reg:"));
      const registrationIds = selected
        .filter((key) => key.startsWith("reg:"))
        .map((key) => key.slice(4));
      if (playerIds.length && tournamentIds.length) {
        const enrolled = await context.supabase
          .from("tournament_players")
          .select(`player_id, player:players(${PLAYER_COLUMNS})`)
          .in("tournament_id", tournamentIds)
          .in("player_id", playerIds);
        if (enrolled.error) throw new Error(enrolled.error.message);
        for (const row of (enrolled.data ?? []) as unknown as {
          player_id: string;
          player: ExportRegistration["player"];
        }[]) {
          if (row.player)
            players.set(row.player_id, {
              player: { ...row.player, club_name: row.player.clubs?.name ?? null },
              registrations: [],
            });
        }
        const regs = await context.supabase
          .from("registrations")
          .select(REGISTRATION_COLUMNS)
          .in("tournament_id", tournamentIds)
          .in("player_id", playerIds)
          .is("deleted_at", null)
          .not("status", "in", "(rejected,cancelled,withdrawn)")
          .order("submitted_at", { ascending: true });
        if (regs.error) throw new Error(regs.error.message);
        registrations.push(...((regs.data ?? []) as unknown as ExportRegistration[]));
      }
      if (data.scope === "event") {
        const filters = [
          ...(playerIds.length ? [`player_id.in.(${playerIds.join(",")})`] : []),
          ...(registrationIds.length ? [`id.in.(${registrationIds.join(",")})`] : []),
        ];
        const regs = await context.supabase
          .from("registrations")
          .select(REGISTRATION_COLUMNS)
          .eq("event_id", data.id)
          .is("tournament_id", null)
          .is("parent_registration_id", null)
          .is("deleted_at", null)
          .not("status", "in", "(rejected,cancelled,withdrawn)")
          .or(filters.join(","))
          .order("submitted_at", { ascending: true });
        if (regs.error) throw new Error(regs.error.message);
        for (const row of (regs.data ?? []) as unknown as ExportRegistration[]) {
          const key = row.player_id ?? `reg:${row.id}`;
          if (!players.has(key))
            players.set(key, {
              player: row.player
                ? { ...row.player, club_name: row.player.clubs?.name ?? null }
                : {
                    name: row.full_name,
                    phone: row.phone,
                    email: row.email,
                    dob: row.dob,
                    rating: row.rating,
                    federation: row.federation,
                    external_id: row.external_id,
                  },
              registrations: [],
            });
          registrations.push(row);
        }
      }
    }
    const parentIds = eventId
      ? [
          ...new Set(
            registrations.flatMap((row) =>
              row.parent_registration_id ? [row.parent_registration_id] : [],
            ),
          ),
        ]
      : [];
    for (let start = 0; start < parentIds.length; start += 200) {
      const parents = await context.supabase
        .from("registrations")
        .select(REGISTRATION_COLUMNS)
        .in("id", parentIds.slice(start, start + 200))
        .eq("event_id", eventId ?? "")
        .is("tournament_id", null)
        .is("parent_registration_id", null)
        .is("deleted_at", null);
      if (parents.error) throw new Error(parents.error.message);
      // Only parents referenced by in-scope entries contribute answers.
      for (const parent of (parents.data ?? []) as unknown as ExportRegistration[]) {
        for (const entry of registrations.filter(
          (row) => row.parent_registration_id === parent.id,
        )) {
          if (entry.player_id) players.get(entry.player_id)?.registrations.push(parent);
        }
      }
      registrations.push(...((parents.data ?? []) as unknown as ExportRegistration[]));
    }
    for (const row of registrations) {
      players.get(row.player_id ?? `reg:${row.id}`)?.registrations.push(row);
    }
    const formIds = [
      ...new Set(registrations.flatMap((row) => (row.form_id ? [row.form_id] : []))),
    ];
    const fields: CollectedField[] = [];
    for (let start = 0; start < formIds.length; start += 200) {
      const result = await context.supabase
        .from("registration_form_fields")
        .select("form_id, field_key, label, field_type, config")
        .in("form_id", formIds.slice(start, start + 200))
        .order("position", { ascending: true });
      if (result.error) throw new Error(result.error.message);
      fields.push(
        ...((result.data ?? []) as unknown as (CollectedField & {
          config: Record<string, RegistrationJson>;
        })[]),
      );
    }
    return buildPlayerDetailsSheet(
      targetRow.name,
      [...new Set(data.selected)].flatMap((key) => {
        const registration = key.startsWith("reg:")
          ? registrations.find((row) => row.id === key.slice(4))
          : undefined;
        const player = players.get(registration?.player_id ?? key);
        return player ? [player] : [];
      }),
      fields,
    );
  });
