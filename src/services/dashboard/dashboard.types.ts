/**
 * Dashboard analytics contracts (Phase: dashboard overview).
 * Presentation components consume these DTOs only — never Supabase directly.
 */

export type DashboardPeriod =
  "this-month" | "last-month" | "last-3-months" | "last-6-months" | "last-12-months" | "this-year";

export const DASHBOARD_PERIODS: { value: DashboardPeriod; label: string }[] = [
  { value: "this-month", label: "This Month" },
  { value: "last-month", label: "Last Month" },
  { value: "last-3-months", label: "Last 3 Months" },
  { value: "last-6-months", label: "Last 6 Months" },
  { value: "last-12-months", label: "Last 12 Months" },
  { value: "this-year", label: "This Year" },
];

export interface ParticipationPoint {
  /** Full month name, e.g. "August". */
  month: string;
  /** Short month label used on the x-axis, e.g. "Aug". */
  shortMonth: string;
  /** ISO year-month key, e.g. "2026-08". */
  key: string;
  events: number;
  tournaments: number;
  players: number;
}

export interface ParticipationOverview {
  totalPlayers: number;
  totalEvents: number;
  totalTournaments: number;
  series: ParticipationPoint[];
}
