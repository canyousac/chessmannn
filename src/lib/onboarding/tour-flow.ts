// Pure routing logic for the Getting Started tour. Given the active step and
// the current URL it decides whether to navigate, or which real UI target to
// highlight with which buttons. Never performs business actions.

import type { TourAudience, TourStepDef } from "./tour-steps";
import { tourStepsFor } from "./tour-steps";

export interface TourSession {
  userId: string;
  audience: TourAudience;
  step: number;
  replay: boolean;
  /** Tournament chosen by the user during the tour. */
  slug: string | null;
  /** The user has no tournament; tournament steps are explained without one. */
  noTournament: boolean;
}

export type TourPlace =
  | { kind: "list" }
  | { kind: "tournament"; slug: string }
  | { kind: "public"; slug: string }
  | { kind: "other" };

/** Read-only demo tournament used when the user has none. */
export { DEMO_TOURNAMENT_SLUG as DEMO_SLUG } from "./demo-tournament";
import { DEMO_TOURNAMENT_SLUG as DEMO_SLUG } from "./demo-tournament";

export function placeOf(pathname: string): TourPlace {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/workspace/tournaments") return { kind: "list" };
  const t = /^\/tournaments\/([^/]+)$/.exec(path);
  if (t) return { kind: "tournament", slug: decodeURIComponent(t[1]!) };
  const p = /^\/t\/([^/]+)$/.exec(path);
  if (p) return { kind: "public", slug: decodeURIComponent(p[1]!) };
  return { kind: "other" };
}

export type TourAction =
  | "next"
  | "prev"
  | "finish"
  | "view-public"
  | "back-to-tournament"
  | "choose-another"
  | "continue-without";

export interface TourButton {
  label: string;
  action: TourAction;
  primary?: boolean;
}

export type NavTarget =
  | { kind: "list" }
  | { kind: "tournament"; slug: string; tab?: "players" | "rounds" | "standings" }
  | { kind: "public"; slug: string };

export interface TourView {
  targets: string[];
  title: string;
  description: string;
  buttons: TourButton[];
  /** Missing target means the tournament could not be opened. */
  required?: boolean;
  /** Shown instead when a required target never appears. */
  missing?: { title: string; description: string; buttons: TourButton[] };
  /** Tournament list: offer a no-tournament path when it is empty. */
  selecting?: boolean;
}

export type TourDecision =
  | { kind: "navigate"; to: NavTarget }
  | { kind: "adopt"; slug: string }
  | { kind: "show"; view: TourView };

const BACK: TourButton = { label: "Back", action: "prev" };
const NEXT: TourButton = { label: "Next", action: "next", primary: true };
const TOURNAMENT_STEPS = new Set(["checkin", "rounds", "standings", "public"]);

const UNAVAILABLE = {
  title: "Tournament unavailable",
  description: "We couldn't open this tournament. Choose another one to continue the tour.",
  buttons: [{ label: "Choose another tournament", action: "choose-another", primary: true }],
} satisfies TourView["missing"];

export function decideTourStep(session: TourSession, pathname: string): TourDecision {
  const steps = tourStepsFor(session.audience);
  const index = Math.max(0, Math.min(session.step, steps.length - 1));
  const def: TourStepDef = steps[index]!;
  const first = index === 0;
  const last = index === steps.length - 1;
  const nav = [...(first ? [] : [BACK]), NEXT];
  const place = placeOf(pathname);
  const base = { title: def.title, description: def.description };

  if (last) {
    return {
      kind: "show",
      view: {
        ...base,
        targets: def.targets,
        buttons: [BACK, { label: "Finish Tour", action: "finish", primary: true }],
      },
    };
  }

  if (!TOURNAMENT_STEPS.has(def.id)) {
    if (place.kind !== "list") return { kind: "navigate", to: { kind: "list" } };
    return { kind: "show", view: { ...base, targets: def.targets, buttons: nav } };
  }

  // Legacy "continue without a tournament" sessions now use the demo.
  const slug = session.slug ?? (session.noTournament ? DEMO_SLUG : null);
  if (!slug) {
    if (place.kind === "tournament") return { kind: "adopt", slug: place.slug };
    if (place.kind !== "list") return { kind: "navigate", to: { kind: "list" } };
    return {
      kind: "show",
      view: {
        title: "Choose a tournament",
        description:
          "Click one of your tournaments to open it. The tour continues inside it — nothing is changed.",
        targets: ["tournament-list"],
        buttons: [BACK],
        selecting: true,
      },
    };
  }

  const atTournament = place.kind === "tournament" && place.slug === slug;
  const atPublic = place.kind === "public" && place.slug === slug;
  // The user opened a different tournament by hand: follow them.
  if (place.kind === "tournament" && !atTournament) return { kind: "adopt", slug: place.slug };

  if (def.id === "checkin" || def.id === "rounds") {
    if (!atTournament) {
      const tab = def.id === "checkin" ? "players" : "rounds";
      return { kind: "navigate", to: { kind: "tournament", slug, tab } };
    }
    return {
      kind: "show",
      view: {
        ...base,
        targets: [def.id === "checkin" ? "tab-players" : "tab-rounds"],
        buttons: nav,
        required: true,
        missing: UNAVAILABLE,
      },
    };
  }

  if (def.id === "standings") {
    if (atPublic) {
      return {
        kind: "show",
        view: {
          title: def.title,
          description:
            "See tournament standings, player rankings and results on the public page. Standings and tie-breaks update as results are saved.",
          targets: ["standings-table"],
          buttons: nav,
          required: true,
          missing: {
            title: "Public page is off",
            description:
              "This tournament's public page isn't published yet. Turn it on from Share on the tournament page, then try again.",
            buttons: [BACK, { label: "Back to Tournament", action: "back-to-tournament" }, NEXT],
          },
        },
      };
    }
    if (!atTournament) return { kind: "navigate", to: { kind: "tournament", slug } };
    return {
      kind: "show",
      view: {
        title: def.title,
        description:
          "The public tournament page displays live standings and results. Open it to see them for this tournament.",
        targets: ["tab-standings"],
        buttons: [BACK, { label: "View Public Standings", action: "view-public", primary: true }],
        required: true,
        missing: UNAVAILABLE,
      },
    };
  }

  // def.id === "public": the Share control lives on the organizer page.
  const shareText =
    "Share the live tournament page with players and spectators so they can follow pairings and standings.";
  if (atPublic) {
    return {
      kind: "show",
      view: {
        title: def.title,
        description: `${shareText} The Share control is on your tournament page.`,
        targets: [],
        buttons: [
          BACK,
          { label: "Back to Tournament", action: "back-to-tournament", primary: true },
        ],
      },
    };
  }
  if (!atTournament) return { kind: "navigate", to: { kind: "tournament", slug } };
  return {
    kind: "show",
    view: {
      title: def.title,
      description: shareText,
      targets: ["share-public-page"],
      buttons: nav,
    },
  };
}

// ---- Session (survives refresh and route changes within the tab) ----

const SESSION_KEY = "cm.onboarding.session";
export const TOUR_SESSION_EVENT = "chessmanager:tour-session";

export function readTourSession(): TourSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<TourSession>;
    if (typeof s.userId !== "string" || (s.audience !== "organizer" && s.audience !== "staff"))
      return null;
    return {
      userId: s.userId,
      audience: s.audience,
      step: Number(s.step) || 0,
      replay: s.replay === true,
      slug: typeof s.slug === "string" && s.slug ? s.slug : null,
      noTournament: s.noTournament === true,
    };
  } catch {
    return null;
  }
}

export function writeTourSession(session: TourSession | null) {
  try {
    if (session) window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable: tour still runs for this page view */
  }
}

export function startTourSession(session: TourSession) {
  writeTourSession(session);
  window.dispatchEvent(new CustomEvent(TOUR_SESSION_EVENT));
}
