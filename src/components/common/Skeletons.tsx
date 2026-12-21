// Shared skeleton vocabulary.
//
// Presentation only. These exist so every data-driven screen can reserve the
// shape of its real content while loading instead of showing a blank page or a
// generic spinner. They reuse the existing `Skeleton` block and design tokens —
// no new visual language, no new colours.
//
// Table-shaped loading lives in `PanelStates.tsx` (PanelTableSkeleton); this
// file covers page headers, cards and rows.

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Title + optional subtitle + optional trailing action, matching page headers. */
export function PageHeaderSkeleton({
  withAction = true,
  withSubtitle = true,
  className,
}: {
  withAction?: boolean;
  withSubtitle?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3", className)}
      aria-hidden="true"
    >
      <div className="min-w-0 space-y-2">
        <Skeleton className="h-6 w-48 max-w-full" />
        {withSubtitle ? <Skeleton className="h-3.5 w-72 max-w-full" /> : null}
      </div>
      {withAction ? <Skeleton className="h-9 w-32 rounded-full" /> : null}
    </div>
  );
}

/** Detail-screen header: title, status pill and a metadata line. */
export function DetailHeaderSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-3", className)} aria-hidden="true">
      <Skeleton className="h-3 w-40" />
      <Skeleton className="h-7 w-64 max-w-full" />
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-5 w-24 rounded-full" />
        <Skeleton className="h-3.5 w-56 max-w-full" />
      </div>
    </div>
  );
}

/** Row of summary statistics under a detail header. */
export function StatsSkeleton({ items = 3, className }: { items?: number; className?: string }) {
  return (
    <div
      className={cn("grid gap-2", className)}
      style={{ gridTemplateColumns: `repeat(${items}, minmax(0, 1fr))` }}
      aria-hidden="true"
    >
      {Array.from({ length: items }, (_, i) => (
        <div key={i} className="space-y-2 rounded-card bg-surface-1 p-3">
          <Skeleton className="h-2.5 w-12" />
          <Skeleton className="h-5 w-10" />
        </div>
      ))}
    </div>
  );
}

/** Tab strip placeholder so tabs don't pop in after the data resolves. */
export function TabBarSkeleton({ tabs = 4, className }: { tabs?: number; className?: string }) {
  return (
    <div className={cn("flex gap-2 border-b border-hairline pb-2.5", className)} aria-hidden="true">
      {Array.from({ length: tabs }, (_, i) => (
        <Skeleton key={i} className="h-7 w-20 rounded-md" />
      ))}
    </div>
  );
}

/** Generic card placeholder: title line, body line, footer line. */
export function CardSkeleton({ className, lines = 2 }: { className?: string; lines?: number }) {
  return (
    <div
      className={cn(
        "space-y-3 rounded-card bg-surface-0 p-5 shadow-[var(--elevation-sm)]",
        className,
      )}
      aria-hidden="true"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3", i === 0 ? "w-4/5" : "w-2/5")} />
      ))}
    </div>
  );
}

/** A tournament row/card as it appears in the tournaments list. */
export function TournamentCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn("space-y-2.5 rounded-card border border-hairline bg-surface-0 p-4", className)}
      aria-hidden="true"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-5 w-20 rounded-full" />
      </div>
      <Skeleton className="h-3 w-3/4" />
      <Skeleton className="h-3 w-1/3" />
    </div>
  );
}

/** A registration form card as it appears on the Registrations list. */
export function RegistrationCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn("rounded-card bg-surface-0 p-5 shadow-[var(--elevation-sm)]", className)}
      aria-hidden="true"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-4 w-3/5" />
          <Skeleton className="h-3 w-4/5" />
        </div>
        <Skeleton className="h-5 w-20 rounded-full" />
      </div>
      <div className="mt-4 flex items-center gap-4 border-t border-border pt-3.5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
  );
}

/** A single player/participant row. */
export function PlayerRowSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn("flex items-center gap-3 border-b border-hairline px-2.5 py-3", className)}
      aria-hidden="true"
    >
      <Skeleton className="size-8 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-2.5 w-1/5" />
      </div>
      <Skeleton className="h-3 w-10 shrink-0" />
    </div>
  );
}

export interface SkeletonListProps {
  /** How many placeholders to reserve. 3–5 suits most screens. */
  count?: number;
  className?: string;
  /** Announced to assistive technology while the real content loads. */
  label?: string;
  children?: never;
}

/** Vertical stack of card placeholders with one status announcement. */
export function CardListSkeleton({
  count = 4,
  label = "Loading",
  variant = "card",
  className,
}: SkeletonListProps & { variant?: "card" | "tournament" | "registration" | "player" }) {
  const Item =
    variant === "tournament"
      ? TournamentCardSkeleton
      : variant === "registration"
        ? RegistrationCardSkeleton
        : variant === "player"
          ? PlayerRowSkeleton
          : CardSkeleton;
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={cn(variant === "player" ? "space-y-0" : "space-y-3", className)}
    >
      {Array.from({ length: count }, (_, i) => (
        <Item key={i} />
      ))}
    </div>
  );
}
