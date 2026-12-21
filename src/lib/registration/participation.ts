/**
 * Pure participation summary helpers for the Players page.
 *
 * Registration numbers are NEVER derived here — they arrive verbatim from
 * `registrations.registration_number` (allocated in the database, see
 * `src/lib/registration/numbering.ts` for the format contract). These helpers
 * only group, count and format already-persisted rows for display.
 */

import { STATUS_LABELS } from "@/lib/registration/reports";
import type { RegistrationStatus } from "@/services/registration/registration.types";

export interface ParticipationEntry {
  registration_id: string;
  player_id: string;
  /** Verbatim from the database; null until a number has been issued. */
  registration_number: string | null;
  status: RegistrationStatus;
  scope: "tournament" | "event";
  /** Tournament or event name, when readable under the caller's RLS scope. */
  name: string | null;
  /** Best available date: event start date, else the submission date. */
  date: string | null;
}

export interface ParticipationSummary {
  entries: readonly ParticipationEntry[];
  tournaments: number;
  events: number;
  total: number;
  /** First issued registration number, or null when none has been issued. */
  primaryNumber: string | null;
  /** How many further registrations exist beyond the primary one. */
  extraCount: number;
}

export const EMPTY_PARTICIPATION: ParticipationSummary = Object.freeze({
  entries: Object.freeze([]) as readonly ParticipationEntry[],
  tournaments: 0,
  events: 0,
  total: 0,
  primaryNumber: null,
  extraCount: 0,
});

/** Groups flat registration rows into one summary per player id. */
export function summarizeParticipation(
  entries: readonly ParticipationEntry[],
): Map<string, ParticipationSummary> {
  const byPlayer = new Map<string, ParticipationEntry[]>();
  for (const entry of entries) {
    const list = byPlayer.get(entry.player_id);
    if (list) list.push(entry);
    else byPlayer.set(entry.player_id, [entry]);
  }

  const out = new Map<string, ParticipationSummary>();
  for (const [playerId, list] of byPlayer) {
    const tournaments = list.filter((e) => e.scope === "tournament").length;
    const events = list.length - tournaments;
    const primary = list.find((e) => e.registration_number)?.registration_number ?? null;
    out.set(playerId, {
      entries: list,
      tournaments,
      events,
      total: list.length,
      primaryNumber: primary,
      extraCount: Math.max(0, list.length - 1),
    });
  }
  return out;
}

/** "3 tournaments · 1 event" */
export function formatParticipation(summary: ParticipationSummary): string {
  const parts: string[] = [];
  if (summary.tournaments > 0) {
    parts.push(`${summary.tournaments} tournament${summary.tournaments === 1 ? "" : "s"}`);
  }
  if (summary.events > 0) {
    parts.push(`${summary.events} event${summary.events === 1 ? "" : "s"}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "—";
}

export function participationStatusLabel(status: RegistrationStatus): string {
  return STATUS_LABELS[status] ?? status;
}

/** "Aug 2026" — month + year only, keeps the table compact. */
export function formatParticipationDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}
