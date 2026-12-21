/**
 * Single source of truth for domain state presentation.
 *
 * DESIGN_SYSTEM.md §2 — domain states map onto the feedback roles; they never
 * introduce new hues, and colour is never the only signal (every mapping keeps
 * a human label). Components must read from here instead of inventing their own
 * colour meaning. This module is presentation-only: no business logic.
 */

export type StatusTone = "neutral" | "muted" | "info" | "success" | "warning" | "danger";

export type StatusDomain =
  "tournament" | "registration" | "payment" | "player" | "checkin" | "pairing" | "round" | "result";

export type StatusDescriptor = {
  tone: StatusTone;
  label: string;
  /** States that carry a small status dot next to the label. */
  dot?: boolean;
  /** Live states: the dot gently pulses (static under reduced motion). */
  live?: boolean;
};

const TOURNAMENT: Record<string, StatusDescriptor> = {
  draft: { tone: "muted", label: "Draft", dot: true },
  scheduled: { tone: "info", label: "Scheduled", dot: true },
  registration: { tone: "warning", label: "Registration", dot: true },
  published: { tone: "success", label: "Published", dot: true },
  live: { tone: "success", label: "Live", dot: true, live: true },
  running: { tone: "success", label: "Running", dot: true, live: true },
  paused: { tone: "warning", label: "Paused", dot: true },
  completed: { tone: "neutral", label: "Completed", dot: true },
  finished: { tone: "neutral", label: "Finished", dot: true },
  closed: { tone: "neutral", label: "Closed", dot: true },
  archived: { tone: "muted", label: "Archived", dot: true },
  offline: { tone: "muted", label: "Offline", dot: true },
  cancelled: { tone: "danger", label: "Cancelled" },
};

const REGISTRATION: Record<string, StatusDescriptor> = {
  pending: { tone: "warning", label: "Pending" },
  payment_pending: { tone: "warning", label: "Payment pending" },
  checked_in: { tone: "success", label: "Checked in" },
  approved: { tone: "success", label: "Approved" },
  waitlisted: { tone: "info", label: "Waitlisted" },
  rejected: { tone: "danger", label: "Rejected" },
  withdrawn: { tone: "muted", label: "Withdrawn" },
  cancelled: { tone: "muted", label: "Cancelled" },
};

const PAYMENT: Record<string, StatusDescriptor> = {
  unpaid: { tone: "muted", label: "Unpaid" },
  pending: { tone: "warning", label: "Awaiting verification" },
  awaiting_verification: { tone: "warning", label: "Awaiting verification" },
  reupload_requested: { tone: "warning", label: "Reupload requested" },
  paid: { tone: "success", label: "Paid" },
  verified: { tone: "success", label: "Verified" },
  failed: { tone: "danger", label: "Failed" },
  refunded: { tone: "info", label: "Refunded" },
};

const PLAYER: Record<string, StatusDescriptor> = {
  active: { tone: "neutral", label: "Active" },
  bye: { tone: "info", label: "Bye" },
  withdrawn: { tone: "muted", label: "Withdrawn" },
  unpaired: { tone: "warning", label: "Unpaired" },
  archived: { tone: "muted", label: "Archived" },
};

const CHECKIN: Record<string, StatusDescriptor> = {
  not_checked_in: { tone: "danger", label: "Not checked in" },
  checked_in: { tone: "success", label: "Checked in" },
  late: { tone: "warning", label: "Late" },
  no_show: { tone: "danger", label: "No-show" },
};

const PAIRING: Record<string, StatusDescriptor> = {
  unpublished: { tone: "muted", label: "Unpublished" },
  published: { tone: "info", label: "Published" },
  result_pending: { tone: "warning", label: "Result pending" },
  result_recorded: { tone: "success", label: "Result recorded" },
  forfeit: { tone: "danger", label: "Forfeit" },
};

const ROUND: Record<string, StatusDescriptor> = {
  not_started: { tone: "muted", label: "Not started" },
  in_progress: { tone: "success", label: "In progress", dot: true },
  results_pending: { tone: "warning", label: "Results pending" },
  completed: { tone: "neutral", label: "Completed" },
};

const RESULT: Record<string, StatusDescriptor> = {
  pending: { tone: "warning", label: "Pending" },
  recorded: { tone: "success", label: "Recorded" },
  disputed: { tone: "danger", label: "Disputed" },
  forfeit: { tone: "danger", label: "Forfeit" },
};

const DOMAINS: Record<StatusDomain, Record<string, StatusDescriptor>> = {
  tournament: TOURNAMENT,
  registration: REGISTRATION,
  payment: PAYMENT,
  player: PLAYER,
  checkin: CHECKIN,
  pairing: PAIRING,
  round: ROUND,
  result: RESULT,
};

function humanize(value: string) {
  const text = value.replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Resolve a raw domain value to its presentation descriptor. */
export function getStatusDescriptor(domain: StatusDomain, status: string): StatusDescriptor {
  const key = String(status ?? "")
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return DOMAINS[domain][key] ?? { tone: "neutral", label: humanize(String(status ?? "")) };
}

/** Soft badge classes for a tone. Semantic tokens only — no raw colours. */
export const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  neutral: "bg-neutral-soft text-text-secondary",
  muted: "bg-neutral-soft text-text-muted",
  info: "bg-info-soft text-text-accent",
  success: "bg-success-soft text-text-success",
  warning: "bg-warning-soft text-text-warning",
  danger: "bg-destructive-soft text-text-danger",
};

export const STATUS_DOT_CLASS: Record<StatusTone, string> = {
  neutral: "bg-text-secondary",
  muted: "bg-text-muted",
  info: "bg-text-accent",
  success: "bg-text-success",
  warning: "bg-text-warning",
  danger: "bg-text-danger",
};
