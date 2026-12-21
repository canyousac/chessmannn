// Registration Center — Inbox view chips (UI only).
//
// The server tabs in `@/lib/registration/inbox` are unchanged. This module maps
// the organizer-facing filter chips onto those existing tabs and, for the two
// payment-oriented views, applies a client-side narrowing of the page that was
// already fetched. No new query, no new status, no engine change.

import type { DecoratedInboxRow, InboxTab } from "@/lib/registration/inbox";

export const INBOX_VIEWS = [
  "all",
  "payment_pending",
  "payment_review",
  "approved",
  "rejected",
  "waitlist",
] as const;

export type InboxView = (typeof INBOX_VIEWS)[number];

export const INBOX_VIEW_LABELS: Readonly<Record<InboxView, string>> = Object.freeze({
  all: "All",
  payment_pending: "Payment pending",
  payment_review: "Payment review",
  approved: "Approved",
  rejected: "Rejected",
  waitlist: "Waitlist",
});

/** Which existing server tab backs each chip. */
export const INBOX_VIEW_TAB: Readonly<Record<InboxView, InboxTab>> = Object.freeze({
  all: "inbox",
  payment_pending: "inbox",
  payment_review: "inbox",
  approved: "approved",
  rejected: "rejected",
  waitlist: "waitlist",
});

export function isInboxView(value: unknown): value is InboxView {
  return typeof value === "string" && (INBOX_VIEWS as readonly string[]).includes(value);
}

/** Client-side narrowing for the two payment chips; every other chip is a pass-through. */
export function matchesInboxView(view: InboxView, row: DecoratedInboxRow): boolean {
  if (view === "payment_pending") {
    return row.payment_status === null || row.payment_status === "submitted";
  }
  if (view === "payment_review") return row.payment_status === "pending_verification";
  return true;
}
