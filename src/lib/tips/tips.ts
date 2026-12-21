// Contextual tips: pure content model + registry + dismissal persistence.
// One visual component (ContextualTips) renders any screen's tips from here.

export type TipScreen =
  | "tournaments"
  | "tournament-rounds"
  | "registrations"
  | "clubs"
  | "players"
  | "staff"
  | "payments"
  | "notifications";

export type TipMedia =
  | { type: "video"; src: string; poster?: string; label: string }
  | { type: "gif"; src: string; label: string }
  | { type: "image"; src: string; label: string }
  /** Scripted walkthrough built from real UI primitives (see TIP_WALKTHROUGHS). */
  | { type: "walkthrough"; id: "create-event" | "create-tournament"; label: string }
  /** No real recording yet: render a neutral placeholder, never a fake capture. */
  | { type: "placeholder"; label: string };

/** Facts about the viewer/screen used to filter tips. Never business data. */
export interface TipContext {
  canManage: boolean;
}

export interface TipDef {
  id: string;
  screen: TipScreen;
  title: string;
  description: string;
  steps: string[];
  media: TipMedia;
  /** Optional primary action resolved by the host screen (real flows only). */
  action?: { label: string; actionId: string };
  visible?: (ctx: TipContext) => boolean;
}

export const TIPS: TipDef[] = [
  {
    id: "tournaments.create-event",
    screen: "tournaments",
    title: "Create an event",
    description:
      "Events let you group multiple tournaments under one heading, making it easier to organize related tournaments such as age groups or competition sections.",
    steps: [
      "Select New event.",
      "Enter the event details and dates requested by the form.",
      "Save the event and add tournaments under it.",
      "Manage the tournament sections and publish them when ready.",
    ],
    // Swap for { type: "video", src, poster, label } once a recording exists.
    media: {
      type: "walkthrough",
      id: "create-event",
      label: "Creating an event from the Tournaments page",
    },
    // Arbiters cannot create events.
    visible: (ctx) => ctx.canManage,
  },
  {
    id: "tournaments.create-tournament",
    screen: "tournaments",
    title: "Create a tournament",
    description:
      "Select New tournament, enter a name and dates, then choose the rounds, pairing system and tournament type. Select Create when ready.",
    steps: [
      "Select New tournament.",
      "Enter the tournament name and dates.",
      "Choose the rounds, pairing system and tournament type.",
      "Select Create, then add your players.",
    ],
    media: {
      type: "walkthrough",
      id: "create-tournament",
      label: "Creating a tournament from the Tournaments page",
    },
    visible: (ctx) => ctx.canManage,
  },
];

export function tipsFor(screen: TipScreen, ctx: TipContext): TipDef[] {
  return TIPS.filter((t) => t.screen === screen && (t.visible?.(ctx) ?? true));
}

const KEY = (screen: TipScreen) => `chessmanager.tips.dismissed.${screen}`;

export function isTipsDismissed(screen: TipScreen): boolean {
  try {
    return window.localStorage.getItem(KEY(screen)) === "1";
  } catch {
    return false;
  }
}

export function setTipsDismissed(screen: TipScreen, dismissed: boolean): void {
  try {
    if (dismissed) window.localStorage.setItem(KEY(screen), "1");
    else window.localStorage.removeItem(KEY(screen));
  } catch {
    /* storage unavailable: dismissal lasts for this session only */
  }
}
