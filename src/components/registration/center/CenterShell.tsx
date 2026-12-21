// Registration Center — visual shell primitives (presentation only).
//
// These implement the Registration Center design language: a breadcrumb trail,
// a compact title row, an underlined tab bar and a flat hairline panel that
// every tab renders inside. No data access, no business logic.

import { type ReactNode, useEffect } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { navTabCountClass, navTabListClass, navTabTriggerClass } from "@/components/ui/tab-styles";
import { useScrollEdges } from "@/hooks/useScrollEdges";
import { ScrollEdgeFades } from "@/components/common/ScrollEdgeFades";

export interface CenterBreadcrumbProps {
  /** Leading crumbs, rendered muted; the last child is the status pill. */
  items: ReactNode[];
  trailing?: ReactNode;
  className?: string;
}

export function CenterBreadcrumb({ items, trailing, className }: CenterBreadcrumbProps) {
  return (
    <nav
      aria-label="Breadcrumb"
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-1.5 type-footnote text-text-muted",
        className,
      )}
    >
      {items.map((item, index) => (
        <span key={index} className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate">{item}</span>
          {index < items.length - 1 || trailing ? (
            <ChevronRight className="size-3.5 shrink-0" aria-hidden />
          ) : null}
        </span>
      ))}
      {trailing}
    </nav>
  );
}

export type CenterPillTone = "success" | "warning" | "danger" | "accent" | "neutral";

const PILL_TONES: Readonly<Record<CenterPillTone, string>> = {
  success: "bg-bg-success text-text-success",
  warning: "bg-bg-warning text-text-warning",
  danger: "bg-bg-danger text-text-danger",
  accent: "bg-bg-accent text-text-accent",
  neutral: "bg-surface-2 text-text-secondary",
};

export function CenterPill({
  tone = "neutral",
  className,
  children,
}: {
  tone?: CenterPillTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1 rounded-full px-2.5 type-caption-1 font-medium whitespace-nowrap",
        PILL_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export interface CenterTitleRowProps {
  title: string;
  className?: string;
  /** Inline companion to the title (e.g. a status badge), centered with it. */
  titleExtra?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
}

export function CenterTitleRow({
  title,
  className,
  titleExtra,
  description,
  actions,
  meta,
}: CenterTitleRowProps) {
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex sm:flex-wrap sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.021em] sm:text-[1.75rem]">
            {title}
          </h1>
          {titleExtra}
        </div>
        {description ? <p className="mt-1.5 text-sm text-text-secondary">{description}</p> : null}
        {meta ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 type-caption-1 text-text-muted">
            {meta}
          </div>
        ) : null}
      </div>

      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export interface CenterTab<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export interface CenterTabBarProps<T extends string> {
  label: string;
  value: T;
  tabs: readonly CenterTab<T>[];
  onChange: (next: T) => void;
  /**
   * "underline" keeps the shared nav-tab language (Registration Center);
   * "pill" matches the event workspace button tabs (Tournaments/Players/Reports).
   */
  variant?: "underline" | "pill";
}

/** Pill variant = the exact class stack the event workspace tabs use, so rendered size matches. */
const PILL_LIST_CLASS = cn(
  navTabListClass,
  "relative min-w-0 gap-1.5 overflow-x-auto border-0 p-1 sm:w-fit",
);

const PILL_TRIGGER_CLASS = cn(
  navTabTriggerClass,
  "h-[42px] shrink-0 rounded-full border-0 bg-card px-[18px] pb-0 text-[15px] font-medium text-text-muted sm:text-base",
  "aria-selected:bg-foreground aria-selected:!text-background",
  "data-[state=active]:bg-foreground data-[state=active]:!text-background data-[state=active]:shadow-none",
);

/** Count reads as part of the pill label; flips readable on the active dark pill. */
const PILL_COUNT_CLASS =
  "ml-0.5 text-[0.75rem] font-medium text-text-muted tabular-nums group-aria-selected:!text-background/70 group-data-[state=active]:!text-background/70";

/** Navigation tab bar — pill variant matches the event workspace tabs. */
export function CenterTabBar<T extends string>({
  label,
  value,
  tabs,
  onChange,
  variant = "underline",
}: CenterTabBarProps<T>) {
  const pill = variant === "pill";
  const { ref: scrollerRef, edges, measure } = useScrollEdges<HTMLDivElement>([tabs.length]);

  useEffect(() => {
    if (!pill) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const revealActiveTab = () => {
      const active = scroller.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!active) return;
      // Layout offsets (not screen rects) so page entrance animations or
      // transforms can't skew the measurement.
      const base = active.offsetParent === scroller ? 0 : scroller.offsetLeft;
      const left = active.offsetLeft - base;
      const right = left + active.offsetWidth;
      const view = scroller.clientWidth;
      if (left < scroller.scrollLeft + 4) scroller.scrollLeft = Math.max(0, left - 4);
      else if (right > scroller.scrollLeft + view - 4) scroller.scrollLeft = right - view + 4;
      measure();
    };
    revealActiveTab();
    // First load: layout and web fonts settle after mount, so re-reveal then.
    const frame = requestAnimationFrame(revealActiveTab);
    const timers = [250, 700, 1500].map((ms) => window.setTimeout(revealActiveTab, ms));
    window.addEventListener("load", revealActiveTab);
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (alive) revealActiveTab();
    });
    const observer = new ResizeObserver(revealActiveTab);
    observer.observe(scroller);
    for (const child of Array.from(scroller.children)) observer.observe(child);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener("load", revealActiveTab);
      observer.disconnect();
    };
  }, [pill, value, tabs.length, scrollerRef, measure]);

  return (
    <div className="relative min-w-0 max-w-full">
      <div
        ref={scrollerRef}
        onScroll={measure}
        role="tablist"
        aria-label={label}
        className={pill ? PILL_LIST_CLASS : navTabListClass}
      >
        {tabs.map((tab) => {
          const active = tab.value === value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              data-tour={`tab-${tab.value}`}
              onClick={() => onChange(tab.value)}
              className={pill ? PILL_TRIGGER_CLASS : navTabTriggerClass}
            >
              {tab.label}
              {typeof tab.count === "number" && tab.count > 0 ? (
                <span className={pill ? PILL_COUNT_CLASS : navTabCountClass}>{tab.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      {!pill ? <ScrollEdgeFades edges={edges} /> : null}
    </div>
  );
}

/** The raised panel that holds a tab's content. */
export function CenterPanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-card bg-surface-0 px-5 py-6 shadow-[var(--elevation-sm)] sm:px-8 sm:py-7",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Hairline-framed wrapper for the dense tables used across the center. */
export function CenterTableFrame({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-[24px] border border-hairline bg-surface-0",
        className,
      )}
    >
      {children}
    </div>
  );
}
