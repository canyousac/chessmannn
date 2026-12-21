// Phase 2.4 — tournament overview shown before the form (ADR-0027 §7).
//
// Presentation only: availability comes pre-resolved from the capacity engine.

import { CalendarDays, Flame, MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { PublicRegistrationView } from "@/services/registration/publicRegistration.types";

export interface TournamentOverviewProps {
  view: PublicRegistrationView;
  /** Optional CTA. Omitted when the overview is embedded above the form. */
  onStart?: () => void;
}

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function dateRange(start: string | null, end: string | null): string | null {
  const from = formatDate(start);
  const to = formatDate(end);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  return from ?? to;
}

/** Compact amber-family pill used for the registration status row. */
function StatusChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="bg-bg-warning text-text-warning inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium">
      {children}
    </span>
  );
}

export function TournamentOverview({ view, onStart }: TournamentOverviewProps) {
  const { form, event, tournament, organization, availability } = view;
  const venue =
    form.venue ?? [event?.venue, event?.city, event?.country].filter(Boolean).join(", ") ?? null;
  const dates = dateRange(event?.start_date ?? null, event?.end_date ?? null);
  const seats = availability.isUnlimited ? null : availability.availableSeats;
  const capacity = form.capacity ?? null;
  const taken =
    capacity !== null && seats !== null ? Math.max(0, Math.min(capacity, capacity - seats)) : null;
  const filledPercent =
    capacity !== null && capacity > 0 && taken !== null
      ? Math.round((taken / capacity) * 100)
      : null;

  const statusLabel = availability.isFull
    ? "Registration full"
    : view.acceptingSubmissions
      ? "Registration open"
      : "Registration closed";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip>{statusLabel}</StatusChip>
        {availability.isFull ? (
          <StatusChip>Waiting list</StatusChip>
        ) : seats !== null ? (
          <StatusChip>
            <Flame aria-hidden="true" className="size-3.5" />
            {seats} seats left
          </StatusChip>
        ) : null}
      </div>

      <header className="space-y-1.5">
        <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
          {tournament?.name ?? event?.name ?? form.name}
        </h1>
        <p className="text-muted-foreground text-sm">Organized by {organization.name}</p>
        {dates || venue ? (
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-5 gap-y-1 pt-0.5 text-sm">
            {dates ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays aria-hidden="true" className="size-4 shrink-0" />
                {dates}
              </span>
            ) : null}
            {venue ? (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <MapPin aria-hidden="true" className="size-4 shrink-0" />
                <span className="break-words">{venue}</span>
              </span>
            ) : null}
          </div>
        ) : null}
      </header>

      {capacity !== null && filledPercent !== null ? (
        <section className="border-border bg-card rounded-xl border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="text-sm font-medium">Seats filled</span>
            <span className="text-text-warning text-sm font-medium">
              {taken} of {capacity}
              {seats !== null ? ` · ${seats} left` : ""}
            </span>
          </div>
          <div
            className="bg-muted mt-2.5 h-1.5 w-full overflow-hidden rounded-full"
            role="progressbar"
            aria-label="Seats filled"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={filledPercent}
          >
            <div
              className="bg-warning h-full rounded-full"
              style={{ width: `${filledPercent}%` }}
            />
          </div>
        </section>
      ) : null}

      {form.rules ? (
        <section className="border-border bg-card rounded-xl border px-4 py-3">
          <h2 className="text-sm font-medium">Tournament rules</h2>
          <p className="text-muted-foreground mt-1 text-sm whitespace-pre-wrap">{form.rules}</p>
        </section>
      ) : null}

      {onStart ? (
        <div className="bg-background/95 sticky bottom-0 -mx-4 border-t px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:px-0 sm:py-0 sm:backdrop-blur-none">
          <Button size="lg" className="w-full sm:w-auto" onClick={onStart}>
            {availability.isFull ? "Join the waiting list" : "Register now"}
          </Button>
          {availability.isFull ? (
            <p className="text-muted-foreground mt-2 text-xs">
              All seats are taken. Your entry will be added to the waiting list.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
