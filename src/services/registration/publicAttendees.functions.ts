// Public "Event Attendees" preview for the registration landing page.
//
// Returns only first names, assigned player-avatar paths, and a total count —
// never contact details. Registrations are not anon-readable, so this
// server-only read uses the admin client scoped to the form resolved from its
// public token.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { eventEntryRows } from "@/lib/registration/eventEntryView";

export interface PublicAttendees {
  total: number;
  people: { id: string; name: string; avatarUrl: string | null }[];
}

const EMPTY: PublicAttendees = { total: 0, people: [] };
const PREVIEW = 5;

export const getPublicAttendees = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ token: z.string().trim().min(8).max(128) }).parse(data),
  )
  .handler(async ({ data }): Promise<PublicAttendees> => {
    try {
      const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
      const supabase = getSupabaseAdmin();
      const { data: form } = await supabase
        .from("registration_forms")
        .select("id")
        .eq("public_token", data.token)
        .maybeSingle();
      const formId = (form as { id?: string } | null)?.id;
      if (!formId) return EMPTY;

      // Match the organizer's Entries tab: a combined event submission has a
      // parent row plus tournament-entry rows, but only the entries are shown.
      const { data: rows, error } = await supabase
        .from("registrations")
        .select("id, form_id, parent_registration_id, full_name, player_id")
        .eq("form_id", formId)
        .neq("source", "organizer")
        .is("deleted_at", null);
      if (error) return EMPTY;

      const registrations = eventEntryRows(
        (
          (rows ?? []) as {
            id: string;
            form_id: string;
            parent_registration_id: string | null;
            full_name: string;
            player_id: string | null;
          }[]
        ).map((row) => ({ ...row, tournament_name: null })),
        formId,
      );
      const preview = registrations.slice(0, PREVIEW).map((row) => ({
        ...row,
        player_id: row.player_id ?? row.parent?.player_id ?? null,
      }));
      const playerIds = preview.flatMap((row) => (row.player_id ? [row.player_id] : []));
      const avatarSlugs = new Map<string, string | null>();

      if (playerIds.length > 0) {
        const { data: players } = await supabase
          .from("players")
          .select("id, avatar_slug")
          .in("id", playerIds);
        for (const player of (players ?? []) as { id: string; avatar_slug: string | null }[]) {
          avatarSlugs.set(player.id, player.avatar_slug);
        }
      }

      const { playerAvatarSrc, avatarBySlug, uniqueAvatarSlug, IP_AVATARS } =
        await import("@/lib/avatars/player-avatar");
      // Reserve saved pictures first: a pending registration must never take
      // another player's picture or cause their stored assignment to change.
      const shown = new Set(
        preview.flatMap((row) => {
          const slug = row.player_id ? avatarSlugs.get(row.player_id) : null;
          return avatarBySlug(slug) && slug ? [slug] : [];
        }),
      );
      const people = preview.map((row) => {
        let slug = row.player_id ? (avatarSlugs.get(row.player_id) ?? null) : null;
        if (!avatarBySlug(slug)) {
          slug = uniqueAvatarSlug(shown, row.player_id ?? row.parent?.id ?? row.id);
          // The seeded helper can repeat candidates; guarantee a free picture
          // for this small preview without modifying any player records.
          if (!slug || shown.has(slug)) {
            slug = IP_AVATARS.find((avatar) => !shown.has(avatar.slug))?.slug ?? slug;
          }
        }
        if (slug) shown.add(slug);
        return {
          id: row.id,
          name: row.full_name.trim().split(/\s+/)[0] ?? "Player",
          avatarUrl: playerAvatarSrc({ playerId: row.player_id, avatarSlug: slug }),
        };
      });
      return { total: registrations.length, people };
    } catch {
      return EMPTY;
    }
  });
