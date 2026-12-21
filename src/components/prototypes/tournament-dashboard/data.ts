// Prototype-only mock data for the Tournament Dashboard design exploration.
// Nothing here touches production data or server functions. Shapes mirror the
// real fields the app already has (tournaments, rounds, enrollments,
// registrations, payments, check-ins) so the compositions can be judged
// against realistic information.

export type PrototypeState = "before" | "checkin" | "running" | "completed";

export const PROTOTYPE_STATES: { value: PrototypeState; label: string }[] = [
  { value: "before", label: "Before tournament" },
  { value: "checkin", label: "Check-in period" },
  { value: "running", label: "Running" },
  { value: "completed", label: "Completed" },
];

export interface PrototypeSnapshot {
  /** Tournament context */
  name: string;
  slug: string;
  /** Maps to tournaments.status */
  status: "draft" | "registration_open" | "in_progress" | "completed";
  venue: string;
  dateLabel: string;
  numRounds: number;
  currentRound: number;
  /** Maps to rounds.status */
  roundPhase: "pending" | "published" | "in_progress" | "completed" | null;

  /** Health metrics — all exist in the app today */
  registered: number;
  approvedRegistrations: number;
  pendingRegistrations: number;
  pendingPayments: number;
  paidAmountLabel: string;
  checkedIn: number;
  noShows: number;
  boardsTotal: number;
  boardsWithResult: number;

  /** The single promoted action for this state */
  nextAction: { label: string; hint: string };
  /** Things that need attention, most urgent first */
  alerts: { label: string; detail: string; tone: "warning" | "danger" | "info" }[];
  activity: { time: string; text: string }[];
}

const BASE = {
  name: "Bengaluru Rapid Open 2026",
  slug: "bengaluru-rapid-open-2026",
  venue: "Koramangala Indoor Stadium · Hall B",
  numRounds: 7,
  paidAmountLabel: "₹41,600",
} as const;

const SNAPSHOTS: Record<PrototypeState, PrototypeSnapshot> = {
  before: {
    ...BASE,
    status: "registration_open",
    dateLabel: "Sat 12 Sep, 09:30",
    currentRound: 0,
    roundPhase: null,
    registered: 84,
    approvedRegistrations: 74,
    pendingRegistrations: 10,
    pendingPayments: 6,
    checkedIn: 0,
    noShows: 0,
    boardsTotal: 0,
    boardsWithResult: 0,
    nextAction: {
      label: "Review 10 pending registrations",
      hint: "6 of them are waiting on payment verification",
    },
    alerts: [
      { label: "10 registrations pending", detail: "Oldest waiting 2 days", tone: "warning" },
      { label: "6 payments unverified", detail: "₹4,800 unconfirmed", tone: "warning" },
      { label: "Rounds not configured", detail: "7 rounds · pairing system Swiss", tone: "info" },
    ],
    activity: [
      { time: "14:02", text: "Aarav Menon registered (paid, UPI)" },
      { time: "13:41", text: "Payment verified — Ishita Rao" },
      { time: "12:20", text: "Registration form published" },
    ],
  },
  checkin: {
    ...BASE,
    status: "registration_open",
    dateLabel: "Today, 09:30",
    currentRound: 0,
    roundPhase: "pending",
    registered: 84,
    approvedRegistrations: 82,
    pendingRegistrations: 2,
    pendingPayments: 3,
    checkedIn: 61,
    noShows: 0,
    boardsTotal: 0,
    boardsWithResult: 0,
    nextAction: {
      label: "Open check-in",
      hint: "61 of 82 arrived · pair round 1 when ready",
    },
    alerts: [
      { label: "21 not checked in", detail: "Round 1 starts in 18 min", tone: "danger" },
      { label: "3 payments at the desk", detail: "Cash pending verification", tone: "warning" },
      { label: "2 registrations pending", detail: "Walk-in entries", tone: "info" },
    ],
    activity: [
      { time: "09:12", text: "Checked in — Rohan Bhat (QR)" },
      { time: "09:11", text: "Checked in — 8 players (bulk)" },
      { time: "09:04", text: "Checked in — Meera Iyer (manual)" },
    ],
  },
  running: {
    ...BASE,
    status: "in_progress",
    dateLabel: "Today, round 3 of 7",
    currentRound: 3,
    roundPhase: "in_progress",
    registered: 84,
    approvedRegistrations: 82,
    pendingRegistrations: 0,
    pendingPayments: 1,
    checkedIn: 78,
    noShows: 4,
    boardsTotal: 39,
    boardsWithResult: 31,
    nextAction: {
      label: "Enter results for round 3",
      hint: "8 of 39 boards still open",
    },
    alerts: [
      { label: "8 boards without a result", detail: "Boards 12, 19, 24, 28…", tone: "warning" },
      { label: "4 no-shows in round 3", detail: "Forfeits applied automatically", tone: "info" },
      { label: "1 payment unverified", detail: "₹800 outstanding", tone: "info" },
    ],
    activity: [
      { time: "11:47", text: "Board 31 — 1–0 recorded" },
      { time: "11:45", text: "Board 27 — ½–½ recorded" },
      { time: "11:20", text: "Round 3 pairings published" },
    ],
  },
  completed: {
    ...BASE,
    status: "completed",
    dateLabel: "Finished 12 Sep, 18:40",
    currentRound: 7,
    roundPhase: "completed",
    registered: 84,
    approvedRegistrations: 82,
    pendingRegistrations: 0,
    pendingPayments: 0,
    checkedIn: 78,
    noShows: 4,
    boardsTotal: 39,
    boardsWithResult: 39,
    nextAction: {
      label: "Publish final results",
      hint: "Standings complete · tiebreaks resolved",
    },
    alerts: [{ label: "Final standings ready", detail: "78 players ranked", tone: "info" }],
    activity: [
      { time: "18:40", text: "Round 7 completed" },
      { time: "18:38", text: "Board 1 — 1–0 recorded" },
      { time: "16:05", text: "Round 7 pairings published" },
    ],
  },
};

export function getSnapshot(state: PrototypeState): PrototypeSnapshot {
  return SNAPSHOTS[state];
}

/** Operational areas the real dashboard already links to. */
export const NAV_AREAS = [
  "Players",
  "Check-in",
  "Rounds",
  "Pairings",
  "Standings",
  "Payments",
  "Registrations",
  "Messages",
  "Public page",
  "Settings",
] as const;
