// Registration Center directory — pure presentation helpers for the
// organization-level landing page. No data access, no business logic:
// every number is produced by the existing registration/payment services.

import type { RegistrationFormStatus } from "@/services/registration/registration.types";

export interface RegistrationDirectoryRow {
  tournament_id: string;
  tournament_name: string;
  slug: string;
  form_status: RegistrationFormStatus;
  registrations: number;
  pending: number;
  collected: number;
  currency: string;
  /** Event the tournament belongs to, when it is an event section. */
  event_id?: string | null;
  event_name?: string | null;
  event_slug?: string | null;
}

export const DIRECTORY_STATUS_LABELS: Record<RegistrationFormStatus, string> = {
  draft: "Draft",
  published: "Open",
  closed: "Closed",
};

/** Status filter options offered on the Registration Center landing page. */
export const DIRECTORY_STATUS_FILTERS = ["all", "published", "draft", "closed"] as const;
export type DirectoryStatusFilter = (typeof DIRECTORY_STATUS_FILTERS)[number];

export const DIRECTORY_STATUS_FILTER_LABELS: Record<DirectoryStatusFilter, string> = {
  all: "All statuses",
  published: "Open",
  draft: "Draft",
  closed: "Closed",
};

/**
 * Case-insensitive match on tournament name, slug or event name, optionally
 * narrowed to one registration-form status. Presentation filter only.
 */
export function filterDirectory(
  rows: readonly RegistrationDirectoryRow[],
  search: string,
  status: DirectoryStatusFilter = "all",
): RegistrationDirectoryRow[] {
  const q = search.trim().toLowerCase();
  return rows.filter((row) => {
    if (status !== "all" && row.form_status !== status) return false;
    if (!q) return true;
    return (
      row.tournament_name.toLowerCase().includes(q) ||
      row.slug.toLowerCase().includes(q) ||
      (row.event_name ?? "").toLowerCase().includes(q)
    );
  });
}

export function formatDirectoryAmount(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount)}`;
  }
}

export interface DirectoryTotals {
  tournaments: number;
  registrations: number;
  pending: number;
  collected: number;
}

export function summarizeDirectory(rows: readonly RegistrationDirectoryRow[]): DirectoryTotals {
  return rows.reduce<DirectoryTotals>(
    (acc, row) => ({
      tournaments: acc.tournaments + 1,
      registrations: acc.registrations + row.registrations,
      pending: acc.pending + row.pending,
      collected: acc.collected + row.collected,
    }),
    { tournaments: 0, registrations: 0, pending: 0, collected: 0 },
  );
}

/** An event that owns at least one registration-enabled tournament. */
export interface EventDirectoryGroup {
  event_id: string;
  event_name: string;
  event_slug: string;
  tournaments: RegistrationDirectoryRow[];
  registrations: number;
  pending: number;
  collected: number;
  currency: string;
  /** Open when any child registration form is published. */
  open: boolean;
}

export interface GroupedDirectory {
  events: EventDirectoryGroup[];
  standalone: RegistrationDirectoryRow[];
}

/**
 * Split the directory into event groups and standalone tournaments. Pure
 * presentation grouping over the existing per-tournament rows — the numbers
 * are never recomputed, only summed.
 */
export function groupDirectoryByEvent(rows: readonly RegistrationDirectoryRow[]): GroupedDirectory {
  const events = new Map<string, EventDirectoryGroup>();
  const standalone: RegistrationDirectoryRow[] = [];

  for (const row of rows) {
    if (!row.event_id) {
      standalone.push(row);
      continue;
    }
    const group = events.get(row.event_id) ?? {
      event_id: row.event_id,
      event_name: row.event_name ?? "Event",
      event_slug: row.event_slug ?? "",
      tournaments: [],
      registrations: 0,
      pending: 0,
      collected: 0,
      currency: row.currency,
      open: false,
    };
    group.tournaments.push(row);
    group.registrations += row.registrations;
    group.pending += row.pending;
    group.collected += row.collected;
    group.open = group.open || row.form_status === "published";
    events.set(row.event_id, group);
  }

  return {
    events: [...events.values()].sort((a, b) => a.event_name.localeCompare(b.event_name)),
    standalone,
  };
}
