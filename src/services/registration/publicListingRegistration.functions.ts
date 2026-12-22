// Authoritative public registration availability for event and standalone
// tournament detail pages. Reuses the same published-form + availability
// engines as the registration pages themselves; dates alone never decide.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { eventRegistrationPath, tournamentRegistrationPath } from "@/lib/registration/public-link";
import { loadPublicEventRegistrationForm } from "./publicEventRegistration.functions";
import { loadPublicRegistrationViewByToken } from "./publicRegistration.functions";
import { resolveTournamentFormToken } from "./publicTournamentRegistration.server";

export interface PublicListingRegistration {
  available: boolean;
  /** Existing public registration route when available, null otherwise. */
  href: string | null;
}

const inputSchema = z.object({
  listing_type: z.enum(["event", "tournament"]),
  slug: z.string().trim().min(1).max(160),
});

export const getPublicListingRegistration = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data }): Promise<PublicListingRegistration> => {
    try {
      if (data.listing_type === "event") {
        const form = await loadPublicEventRegistrationForm(data.slug);
        const available =
          form.form !== null && form.form.status === "published" && form.acceptingSubmissions;
        return {
          available,
          href: available ? eventRegistrationPath(data.slug) : null,
        };
      }

      const token = await resolveTournamentFormToken(data.slug);
      if (!token) return { available: false, href: null };
      const view = await loadPublicRegistrationViewByToken(token);
      const available = view.form.status === "published" && view.acceptingSubmissions;
      return {
        available,
        href: available ? tournamentRegistrationPath(data.slug) : null,
      };
    } catch {
      // A missing/unpublished/unavailable form simply hides the Register CTA.
      return { available: false, href: null };
    }
  });
