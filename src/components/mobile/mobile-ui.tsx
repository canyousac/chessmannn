// Shared mobile (small-screen) presentation primitives.
//
// Apple-style building blocks: large titles, pill filter chips, white rounded
// cards, grouped rows, stat tiles and full-screen sheets. These are pure
// presentation — every screen keeps using the existing production data,
// queries and mutations. Desktop layouts never render these.

import * as React from "react";

import { ArrowLeft } from "lucide-react";
import { Link } from "@tanstack/react-router";

import { cn } from "@/lib/utils";

/** Page wrapper: light grouped background + safe-area aware bottom padding. */
export function MobilePage({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("min-h-full w-full pb-4", className)}>{children}</div>;
}

/** Large title header with a single optional trailing action. */
export function MobileLargeTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-1 pt-1 pb-3">
      <div className="min-w-0">
        <h1 className="truncate text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
          {title}
        </h1>
        {subtitle ? <p className="mt-1 text-[0.8125rem] text-text-secondary">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}

/** Sticky top bar for full-screen mobile sheets and detail screens. */
export function MobileTopBar({
  leading,
  title,
  trailing,
}: {
  leading?: React.ReactNode;
  title?: string;
  trailing?: React.ReactNode;
}) {
  return (
    // Opaque bar plus a cover above it: the workspace scroller pads its top edge,
    // and sticky bars stop below that padding, so content would otherwise scroll
    // visibly in the gap above the bar.
    <div
      className={cn(
        "sticky top-0 z-20 -mx-4 items-center gap-2 border-b border-hairline bg-background px-2 py-2 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-14 before:bg-background before:content-[''] sm:before:h-16 md:before:h-6",
        title ? "grid grid-cols-[minmax(3rem,1fr)_auto_minmax(3rem,1fr)]" : "flex justify-between",
      )}
    >
      <div className="flex min-w-0 justify-start">{leading}</div>
      {title ? (
        <p className="truncate text-center text-[0.9375rem] font-semibold">{title}</p>
      ) : null}
      <div className="flex min-w-0 justify-end">{trailing}</div>
    </div>
  );
}

/** Circular back control for mobile detail screens: a round bordered button.
 * With `floating`, it overlays the top-left of the page content (like the
 * Lovable header) instead of reserving a top-bar row — the nearest positioned
 * ancestor must be the page wrapper. */
export function MobileBackButton({
  to,
  params,
  ariaLabel = "Back",
  floating = false,
}: {
  to: "/tournaments" | "/workspace/tournaments" | "/demo" | "/events/$id";
  params?: Record<string, string>;
  ariaLabel?: string;
  floating?: boolean;
}) {
  return (
    <Link
      to={to}
      {...(params ? { params } : {})}
      aria-label={ariaLabel}
      className={cn(
        "press flex size-10 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-2 text-text-secondary transition-colors hover:text-text-primary",
        floating &&
          "absolute top-3 left-3 z-30 border-transparent bg-background/70 shadow-[var(--elevation-sm)] backdrop-blur-md",
      )}
    >
      <ArrowLeft className="size-5" aria-hidden />
    </Link>
  );
}

export interface MobileChip<T extends string> {
  value: T;
  label: string;
  count?: number;
}

/** Horizontally scrolling pill filters. */
export function MobileChipRow<T extends string>({
  label,
  chips,
  value,
  onChange,
}: {
  label: string;
  chips: readonly MobileChip<T>[];
  value: T;
  onChange: (next: T) => void;
}) {
  const rowRef = React.useRef<HTMLDivElement>(null);

  // Keep the selected chip fully in view: on first open the row starts at the
  // left edge, which can leave a trailing selected chip (e.g. Entries) cut off.
  React.useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const reveal = () => {
      const active = row.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!active) return;
      const pad = 16;
      const left = active.offsetLeft;
      const right = left + active.offsetWidth;
      if (left - pad < row.scrollLeft) row.scrollLeft = Math.max(0, left - pad);
      else if (right + pad > row.scrollLeft + row.clientWidth)
        row.scrollLeft = right + pad - row.clientWidth;
    };
    reveal();
    const frame = requestAnimationFrame(reveal);
    const timers = [150, 500, 1200].map((ms) => window.setTimeout(reveal, ms));
    let alive = true;
    void document.fonts?.ready.then(() => alive && reveal());
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
    observer?.observe(row);
    for (const child of Array.from(row.children)) observer?.observe(child);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      timers.forEach((t) => window.clearTimeout(t));
      observer?.disconnect();
    };
  }, [value, chips.length]);

  return (
    <div
      ref={rowRef}
      role="tablist"
      aria-label={label}
      className="relative -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {chips.map((chip) => {
        const active = chip.value === value;
        return (
          <button
            key={chip.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(chip.value)}
            className={cn(
              "min-h-9 shrink-0 rounded-full px-3.5 text-[0.8125rem] font-medium whitespace-nowrap transition-colors",
              active
                ? "bg-primary text-primary-foreground"
                : "bg-control text-text-secondary hover:text-text-primary",
            )}
          >
            {chip.label}
            {typeof chip.count === "number" && chip.count > 0 ? (
              <span className={cn("ml-1.5", active ? "opacity-80" : "text-text-muted")}>
                {chip.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** White rounded card used for list items and grouped content. */
export function MobileCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-card border border-hairline bg-surface-0 shadow-[var(--elevation-sm)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Grouped list section (iOS inset grouped table). */
export function MobileGroup({
  label,
  children,
  className,
}: {
  label?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-2", className)}>
      {label ? (
        <h2 className="px-1 text-[0.6875rem] font-semibold tracking-[0.06em] text-text-muted uppercase">
          {label}
        </h2>
      ) : null}
      {children}
    </section>
  );
}

/** A single label/value row inside a grouped card. */
export function MobileRow({
  label,
  value,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline px-4 py-3 last:border-0",
        className,
      )}
    >
      <span className="min-w-0 text-[0.875rem] text-text-secondary">{label}</span>
      <span className="min-w-0 truncate text-right text-[0.875rem] font-medium">{value}</span>
    </div>
  );
}

/** Compact stat tiles row. */
export function MobileStats({ items }: { items: readonly { label: string; value: string }[] }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map((item) => (
        <MobileCard key={item.label} className="px-3 py-3 text-center">
          <p className="truncate text-[1.125rem] leading-tight font-semibold">{item.value}</p>
          <p className="mt-1 truncate text-[0.6875rem] text-text-muted">{item.label}</p>
        </MobileCard>
      ))}
    </div>
  );
}

/** Empty / no-results state inside a card. */
export function MobileEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <MobileCard className="px-5 py-8 text-center">
      <p className="text-[0.9375rem] font-medium">{title}</p>
      {description ? (
        <p className="mx-auto mt-1 max-w-xs text-[0.8125rem] text-text-secondary">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </MobileCard>
  );
}

/** Five-segment (or n-segment) wizard progress indicator. */
export function MobileProgress({ step, total }: { step: number; total: number }) {
  return (
    <div className="flex gap-1.5" aria-hidden>
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          className={cn("h-1 flex-1 rounded-full", index < step ? "bg-primary" : "bg-control")}
        />
      ))}
    </div>
  );
}
