// Pure rules for the first-time welcome flow. The persona a user picks is a
// personalization hint only: it never grants permissions, and every option
// that acts (naming an academy) is gated on the role the server returned.

import type { AcademyRole } from "@/services/academy/academy-authorization";

export const FIRST_RUN_KEY = "first_run";
export const FIRST_RUN_VERSION = 1;
/** tour_version marking a user-requested replay (Settings → Help & Support). */
export const FIRST_RUN_REPLAY_VERSION = 2;

export type Persona =
  "academy_owner" | "coach" | "organizer" | "player" | "parent" | "club_manager" | "other";

export const PERSONAS: { value: Persona; label: string; description: string }[] = [
  {
    value: "academy_owner",
    label: "Academy Owner / Administrator",
    description: "Manage an academy, coaches, students and tournaments.",
  },
  {
    value: "coach",
    label: "Chess Coach",
    description: "Manage students, training activities and tournaments.",
  },
  {
    value: "organizer",
    label: "Tournament Organizer / Arbiter",
    description: "Organize tournaments, pair players, run rounds and publish results.",
  },
  {
    value: "player",
    label: "Individual Player",
    description: "Follow your tournament participation and results.",
  },
  {
    value: "parent",
    label: "Parent / Guardian",
    description: "Follow your child's tournaments and results.",
  },
  {
    value: "club_manager",
    label: "Club Manager",
    description: "Manage a chess club and its members.",
  },
  { value: "other", label: "Other", description: "Set things up later." },
];

export function isPersona(value: unknown): value is Persona {
  return PERSONAS.some((p) => p.value === value);
}

/** Roles offered by the new-user welcome flow; PERSONAS stays for existing users. */
export type OnboardingPersona = "academy_owner" | "organizer";
export const ONBOARDING_PERSONAS: OnboardingPersona[] = ["academy_owner", "organizer"];

export const ONBOARDING_PERSONA_COPY: Record<
  OnboardingPersona,
  { label: string; description: string }
> = {
  academy_owner: {
    label: "Academy Owner / Administrator",
    description: "Manage your academy, coaches, students and tournaments.",
  },
  organizer: {
    label: "Tournament Organizer / Arbiter",
    description: "Organize tournaments, pair players, manage rounds and publish results.",
  },
};

export function isOnboardingPersona(value: unknown): value is OnboardingPersona {
  return ONBOARDING_PERSONAS.includes(value as OnboardingPersona);
}

export type SetupIntent = "create_academy" | "join_academy" | "workspace" | "public_results";

/** Only owners of the workspace bootstrapped for this account may name/brand it. */
export function canCreateAcademy(role: AcademyRole | null | undefined): boolean {
  return role === "owner";
}

/**
 * The setup outcome follows from the role picked plus the server role: an
 * academy owner only "creates" (names) the workspace they already own; anyone
 * else needs an invitation. Organizers continue to their own workspace.
 */
export function intentFor(
  persona: OnboardingPersona | null,
  role: AcademyRole | null | undefined,
): SetupIntent | null {
  if (persona === "organizer") return "workspace";
  if (persona === "academy_owner")
    return canCreateAcademy(role) ? "create_academy" : "join_academy";
  return null;
}

export type FirstRunStep = "appearance" | "persona" | "owner_setup" | "organizer_setup";

export function stepsFor(persona: OnboardingPersona | null): FirstRunStep[] {
  const setup: FirstRunStep[] =
    persona === "academy_owner"
      ? ["owner_setup"]
      : persona === "organizer"
        ? ["organizer_setup"]
        : [];
  // No completion screen: the last setup step leads straight into the app.
  return ["appearance", "persona", ...setup];
}

export function finishDestination(
  intent: SetupIntent | null,
): "/dashboard" | "/workspace/tournaments" | "/" {
  if (intent === "workspace") return "/workspace/tournaments";
  return "/dashboard";
}

/**
 * Show the welcome flow only to genuinely new accounts: not once it was
 * completed, and never for accounts that already went through the workspace
 * tour (existing users, including first sign-in on a new device).
 */
export function shouldShowFirstRun(input: {
  firstRunCompleted: boolean;
  workspaceTourSeen: boolean;
  replayRequested?: boolean;
}): boolean {
  if (input.firstRunCompleted) return false;
  return input.replayRequested === true || !input.workspaceTourSeen;
}
