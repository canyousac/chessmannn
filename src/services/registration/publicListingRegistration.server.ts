// Authoritative public registration availability for event and standalone
// tournament detail pages and discovery cards. Reuses the same published-form +
// availability engines as the registration pages themselves; dates alone never
// decide.

import { eventRegistrationPath, tournamentRegistrationPath } from "@/lib/registration/public-link";
import { loadPublicEventRegistrationForm } from "./publicEventRegistration.functions";
import { loadPublicRegistrationViewByToken } from "./publicRegistration.functions";
import { resolveTournamentFormToken } from "./publicTournamentRegistration.server";

export interface PublicListingRegistration {
  available: boolean;
  /** Existing public registration route when available, null otherwise. */
  href: string | null;
}

export async function resolvePublicListingRegistration(
  listingType: "event" | "tournament",
  slug: string,
): Promise<PublicListingRegistration> {
  try {
    if (listingType === "event") {
      const form = await loadPublicEventRegistrationForm(slug);
      const available =
        form.form !== null && form.form.status === "published" && form.acceptingSubmissions;
      return {
        available,
        href: available ? eventRegistrationPath(slug) : null,
      };
    }

    const token = await resolveTournamentFormToken(slug);
    if (!token) return { available: false, href: null };
    const view = await loadPublicRegistrationViewByToken(token);
    const available = view.form.status === "published" && view.acceptingSubmissions;
    return {
      available,
      href: available ? tournamentRegistrationPath(slug) : null,
    };
  } catch {
    // A missing/unpublished/unavailable form simply hides the Register CTA.
    return { available: false, href: null };
  }
}
