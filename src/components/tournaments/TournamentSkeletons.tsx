// Tournament page loading previews.
//
// Presentation only: each skeleton mirrors the loaded tournament layout
// (header, info strip, pill tabs, players rows, round chips + pairing boards,
// standings, feedback form) so content lands without layout shift. Bars use
// the shared `skeleton-pulse` utility, which is disabled under reduced motion.

import { cn } from "@/lib/utils";

function Bar({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("skeleton-pulse h-3 rounded bg-muted", className)} />
  );
}

function Busy({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Header: breadcrumb, title, status pills and action buttons. */
export function TournamentHeaderSkeleton() {
  return (
    <div className="space-y-3">
      <Bar className="h-3 w-40 max-sm:hidden" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2.5">
          <Bar className="h-7 w-72 max-w-full" />
          <div className="flex flex-wrap gap-2">
            <Bar className="h-5 w-20 rounded-full" />
            <Bar className="h-5 w-16 rounded-full" />
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Bar className="h-9 w-24 rounded-full" />
          <Bar className="h-9 w-9 rounded-full max-sm:hidden" />
        </div>
      </div>
    </div>
  );
}

/** Dates / Venue / Players / Rounds strip. */
export function TournamentSummarySkeleton() {
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-card bg-surface-1 p-3">
          <Bar className="size-8 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Bar className="h-2.5 w-12" />
            <Bar className="h-3.5 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Pill tab row; scrolls rather than wraps on narrow screens. */
export function TournamentTabsSkeleton({ tabs = 5 }: { tabs?: number }) {
  return (
    <div className="flex gap-2 overflow-hidden">
      {Array.from({ length: tabs }, (_, i) => (
        <Bar key={i} className={cn("h-9 shrink-0 rounded-full", i === 0 ? "w-24" : "w-20")} />
      ))}
    </div>
  );
}

/** Player rows: avatar, name + meta, rating and status. */
export function TournamentPlayersSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Busy label="Loading players" className="overflow-hidden rounded-lg border border-hairline">
      <div className="flex items-center gap-3 border-b border-hairline bg-surface-2 px-3 py-2.5">
        <Bar className="h-8 w-56 max-w-[60%] rounded-full" />
        <Bar className="ml-auto h-8 w-20 rounded-full" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t border-hairline px-3 py-3 first:border-t-0"
        >
          <Bar className="size-9 rounded-full" />
          <div className="min-w-0 space-y-1.5">
            <Bar className={cn("h-3.5", i % 2 ? "w-1/2" : "w-2/3")} />
            <Bar className="h-2.5 w-1/3" />
          </div>
          <div className="flex items-center gap-3">
            <Bar className="h-3.5 w-10 max-sm:hidden" />
            <Bar className="h-5 w-16 rounded-full" />
          </div>
        </div>
      ))}
    </Busy>
  );
}

/** One board card built on the real `.rounds-board` geometry. */
function BoardSkeleton({ index }: { index: number }) {
  const names = ["w-3/5", "w-1/2", "w-2/3", "w-[45%]"];
  return (
    <div className="rounds-board">
      <div className="rounds-board-top">
        <span className="rounds-board-number text-muted-foreground/40">{index + 1}</span>
        <div className="min-w-0">
          {[0, 1].map((side) => (
            <div key={side} className="rounds-board-player">
              <Bar className="size-8 shrink-0 rounded-full" />
              <Bar className={cn("h-4 flex-1", names[(index + side) % names.length])} />
              <Bar className="h-2.5 w-9 shrink-0" />
            </div>
          ))}
        </div>
      </div>
      <div className="rounds-board-controls">
        <div className="rounds-board-seg">
          {[0, 1, 2].map((c) => (
            <div key={c} className="rounds-board-choice">
              <Bar className="h-3.5 w-6" />
              <Bar className="mt-1 h-2 w-9" />
            </div>
          ))}
        </div>
        <Bar className="w-12 shrink-0 self-stretch rounded-[14px]" />
      </div>
    </div>
  );
}

/** Pairing boards in the same 1 / 2 / 3 column grid as the loaded round. */
export function TournamentPairingsSkeleton({ boards = 6 }: { boards?: number }) {
  return (
    <div className="rounds-boards">
      {Array.from({ length: boards }, (_, i) => (
        <BoardSkeleton key={i} index={i} />
      ))}
    </div>
  );
}

/**
 * Rounds tab: round chips, the round header (title, actions, progress ring,
 * summary and timer) and the board grid. Rendered inside `.rounds-reference`
 * so the real chip and header measurements apply.
 */
export function TournamentRoundsSkeleton({ label = "Loading rounds" }: { label?: string }) {
  return (
    <Busy label={label} className="block">
      <div className="rounds-tabs flex gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Bar
            key={i}
            className={cn("h-[38px] shrink-0 rounded-full", i === 3 ? "w-40" : "w-[6.5rem]")}
          />
        ))}
      </div>
      <div className="rounds-overview">
        <div className="rounds-heading">
          <Bar className="h-7 w-32 md:h-8" />
          <div className="ml-auto flex gap-2">
            <Bar className="h-10 w-20 rounded-full max-md:hidden" />
            <Bar className="h-10 w-28 rounded-full" />
          </div>
        </div>
        <div className="rounds-info">
          <div className="rounds-ring grid place-items-center">
            <div className="skeleton-pulse size-full rounded-full border-[5px] border-muted" />
          </div>
          <div className="rounds-summary-info space-y-2">
            <Bar className="h-3 w-44 max-w-full" />
            <Bar className="h-7 w-36 rounded-full" />
          </div>
        </div>
      </div>
      <div className="mt-4 md:mt-5">
        <TournamentPairingsSkeleton />
      </div>
    </Busy>
  );
}

/** Standings: rank, player, points and tie-break columns (hidden on phones). */
export function TournamentStandingsSkeleton({
  rows = 8,
  label = "Loading standings",
}: {
  rows?: number;
  label?: string;
}) {
  const row =
    "grid grid-cols-[2rem_minmax(0,1fr)_3rem] gap-3 sm:grid-cols-[2rem_minmax(0,1fr)_3rem_3rem_3rem_3rem]";
  return (
    <Busy label={label} className="space-y-3">
      <Bar className="h-9 w-64 max-w-full rounded-full" />
      <div className="overflow-hidden rounded-lg border border-hairline">
        <div className={cn(row, "items-center border-b border-hairline bg-surface-2 px-3 py-2.5")}>
          {Array.from({ length: 6 }, (_, i) => (
            <Bar key={i} className={cn("h-2.5 w-3/4", i > 2 && "max-sm:hidden")} />
          ))}
        </div>
        {Array.from({ length: rows }, (_, r) => (
          <div
            key={r}
            className={cn(row, "items-center border-t border-hairline px-3 py-3 first:border-t-0")}
          >
            <Bar className="h-3.5 w-5" />
            <Bar className={cn("h-3.5", r % 3 === 0 ? "w-3/5" : "w-1/2")} />
            {Array.from({ length: 4 }, (_, c) => (
              <Bar key={c} className={cn("h-3.5 w-7", c > 0 && "max-sm:hidden")} />
            ))}
          </div>
        ))}
      </div>
    </Busy>
  );
}

/** Feedback form: sub-tabs and question cards. */
export function TournamentFeedbackSkeleton({
  label = "Loading feedback form",
}: {
  label?: string;
}) {
  return (
    <Busy label={label} className="space-y-4">
      <div className="flex gap-2">
        <Bar className="h-8 w-24 rounded-full" />
        <Bar className="h-8 w-24 rounded-full" />
      </div>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="space-y-3 rounded-card border border-hairline bg-surface-0 p-4">
          <Bar className="h-4 w-1/2" />
          <Bar className="h-2.5 w-3/4" />
          <Bar className="h-10 w-full rounded-lg" />
        </div>
      ))}
    </Busy>
  );
}

/** Whole tournament page while the tournament record itself loads. */
export function TournamentPageSkeleton() {
  return (
    <Busy label="Loading tournament" className="block space-y-4">
      <TournamentHeaderSkeleton />
      <TournamentSummarySkeleton />
      <TournamentTabsSkeleton />
      <div className="rounded-card bg-surface-0 p-4 shadow-[var(--elevation-sm)] max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none">
        <div className="mb-4 flex items-center justify-between gap-3">
          <Bar className="h-5 w-24" />
          <Bar className="h-9 w-28 rounded-full" />
        </div>
        <TournamentPlayersSkeleton />
      </div>
    </Busy>
  );
}
