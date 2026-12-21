// Readable tournament registration link (`/t/{slug}/register`): resolves the
// form token server-side plus the share preview crawlers read during SSR.

import { createServerFn } from "@tanstack/react-start";

import { buildEventSocialMeta, type EventSocialMeta } from "@/lib/events/social-meta";
import { tournamentRegistrationPath } from "@/lib/registration/public-link";
import { eventSocialSlugSchema } from "@/services/events/eventSocialMeta.schema";
import { loadFormSocialInput } from "@/services/events/eventSocialMeta.server";
import { resolveTournamentFormToken } from "./publicTournamentRegistration.server";

export interface PublicTournamentRegistration {
  token: string | null;
  meta: EventSocialMeta;
}

/** Anonymous read. Never throws: a missing form resolves to `token: null`. */
export const getPublicTournamentRegistration = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => eventSocialSlugSchema.parse(data))
  .handler(async ({ data }): Promise<PublicTournamentRegistration> => {
    const path = tournamentRegistrationPath(data.slug);
    const fallback = buildEventSocialMeta({ slug: data.slug, path });
    try {
      const token = await resolveTournamentFormToken(data.slug);
      if (!token) return { token: null, meta: fallback };
      try {
        return { token, meta: buildEventSocialMeta(await loadFormSocialInput(token, path)) };
      } catch {
        return { token, meta: fallback };
      }
    } catch {
      return { token: null, meta: fallback };
    }
  });
