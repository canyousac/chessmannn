// Pure definition of the Getting Started tour. Role decides which steps
// appear; nothing here performs business actions.

export const TOUR_KEY = "getting_started";
export const TOUR_VERSION = 1;

export type TourAudience = "organizer" | "staff";

export interface TourStepDef {
  id: string;
  /** data-tour target names, tried in order; first visible one wins. */
  targets: string[];
  title: string;
  description: string;
}

const STEPS: Record<string, TourStepDef> = {
  workspace: {
    id: "workspace",
    targets: ["nav-tournaments"],
    title: "Your tournament workspace",
    description:
      "Every event and tournament you run lives here. Open one to manage players, rounds and results.",
  },
  create: {
    id: "create",
    targets: ["create-tournament"],
    title: "Create a tournament",
    description:
      "Use this button to set up a tournament: name, format (Swiss, round robin or knockout), dates and number of rounds. Nothing is created during this tour.",
  },
  registration: {
    id: "registration",
    targets: ["nav-registrations"],
    title: "Player registration",
    description:
      "Publish registration forms, review incoming entries and share the registration link or QR code with players.",
  },
  checkin: {
    id: "checkin",
    targets: [],
    title: "Check-in",
    description:
      "Inside a tournament, open the Players tab to check players in — scan their QR code or mark them present by hand.",
  },
  rounds: {
    id: "rounds",
    targets: [],
    title: "Rounds and pairings",
    description:
      "The Rounds tab generates pairings for each round. Enter results board by board, then complete the round.",
  },
  standings: {
    id: "standings",
    targets: [],
    title: "Standings and results",
    description:
      "The Results tab updates standings and tie-breaks as soon as results are saved. Print or export them anytime.",
  },
  public: {
    id: "public",
    targets: [],
    title: "Public tournament page",
    description:
      "Use Share on a tournament to send players and spectators a live page with pairings and standings.",
  },
  finish: {
    id: "finish",
    targets: ["nav-settings", "nav-more"],
    title: "You're all set",
    description:
      "Register players, check them in, run rounds, then share results. You can replay this tour anytime from Settings → Help & Support → Take a Tour.",
  },
};

const ORDER: Record<TourAudience, string[]> = {
  organizer: [
    "workspace",
    "create",
    "registration",
    "checkin",
    "rounds",
    "standings",
    "public",
    "finish",
  ],
  // Arbiters/staff only see the tournaments they were given; no creation or
  // organization-wide registration controls.
  staff: ["workspace", "checkin", "rounds", "standings", "public", "finish"],
};

export function audienceForRole(role: string | null | undefined): TourAudience {
  return role === "orbiter" ? "staff" : "organizer";
}

export function tourStepsFor(audience: TourAudience): TourStepDef[] {
  return ORDER[audience].map((id) => STEPS[id]!);
}

export function clampStep(step: number, total: number): number {
  if (!Number.isFinite(step) || step < 0) return 0;
  return Math.min(Math.floor(step), Math.max(0, total - 1));
}
