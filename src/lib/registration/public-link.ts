// Phase 2.6 — canonical public registration URL shape (client + organizer UI).

/** Path of the public registration page for a form's public token. */
export function publicRegistrationPath(token: string): string {
  return `/register/${token}`;
}

/** Path of the public status ("track my registration") page for a registration token. */
export function registrationStatusPath(token: string): string {
  return `/status/${token}`;
}

/** Start a different player, never resume the previous player's payment. */
export function registerAnotherPlayerPath(registerPath: string | null): string | null {
  if (!registerPath) return null;
  const [path] = registerPath.split(/[?#]/);
  if (
    !path ||
    !(
      /^\/(?:register|event)\/[\w-]+(?:\/[\w-]+)?$/.test(path) ||
      /^\/t\/[\w-]+\/register$/.test(path)
    )
  )
    return null;
  return `${path}?new=1`;
}

/**
 * Path that opens the public registration form at its payment step (step 4)
 * for an existing registration — used when an organizer asks for a new
 * payment screenshot.
 */
export function paymentUploadPath(formToken: string, registrationToken: string): string {
  return `${publicRegistrationPath(formToken)}?r=${encodeURIComponent(registrationToken)}&step=payment`;
}

/**
 * Path that reopens the existing payment step of whichever public registration
 * page a registration came from (`/register/{token}` or
 * `/register/event/{slug}`), for a registrant who skipped paying.
 */
export function resumePaymentPath(
  registerPath: string | null,
  registrationToken: string,
): string | null {
  if (!registerPath) return null;
  const [path] = registerPath.split("?");
  if (!path) return null;
  return `${path}?r=${encodeURIComponent(registrationToken)}&step=payment`;
}

/** Path of the public page of a tournament. */
export function publicTournamentPath(slug: string): string {
  return `/t/${slug}`;
}

/** Path of the public information page of an event. */
export function publicEventPath(slug: string): string {
  return `/event/${slug}`;
}

/**
 * Readable registration link for a standalone tournament form
 * (`/t/{slug}/register`); the form token stays internal.
 */
export function tournamentRegistrationPath(slug: string): string {
  return `${publicTournamentPath(slug)}/register`;
}

/**
 * The link organizers share for a registration form: named after its event or
 * tournament when the slug is known, the token link otherwise.
 */
export function shareableRegistrationPath(form: {
  token: string;
  targetType?: "event" | "tournament" | string | null;
  targetSlug?: string | null;
}): string {
  if (form.targetSlug && form.targetType === "tournament")
    return tournamentRegistrationPath(form.targetSlug);
  if (form.targetSlug && form.targetType === "event") return eventRegistrationPath(form.targetSlug);
  return publicRegistrationPath(form.token);
}

/**
 * Shareable feedback link named after its event or standalone tournament
 * (`/event/{slug}/feedback`, `/t/{slug}/feedback`) instead of the form token.
 */
export function publicFeedbackPath(kind: "event" | "tournament", slug: string): string {
  return `${kind === "event" ? publicEventPath(slug) : publicTournamentPath(slug)}/feedback`;
}

/**
 * Path of the shareable EVENT-level public registration page, where a
 * participant chooses which tournaments of the event to enter.
 */
export function eventRegistrationPath(slug: string): string {
  return `/register/event/${slug}`;
}

/**
 * Absolute URL for a public path, derived from the current origin so the same
 * code works on localhost, previews, staging, production and custom domains.
 * Returns the path unchanged during SSR (no origin available).
 */
export function absolutePublicUrl(path: string): string {
  if (typeof window === "undefined") return path;
  return `${window.location.origin}${path}`;
}
