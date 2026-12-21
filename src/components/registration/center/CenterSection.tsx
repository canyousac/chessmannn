// Registration Center — shared presentation primitives.
//
// Every tab of the Registration Center uses these so spacing, headers, filter
// chips, stats and empty states look identical across Overview, Inbox,
// Payments, Reports, Builder and Settings. Presentation only: no data access,
// no business logic.

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Vertical rhythm shared by every Registration Center tab. */
export const CENTER_STACK = "space-y-5";

export interface CenterSectionProps {
  title: string;
  description?: string;
  /** Inline companion to the title (e.g. an info marker), centered with it. */
  titleExtra?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Extra classes for the header row only (e.g. pinning actions to the right). */
  headerClassName?: string;
}

export function CenterSection({
  title,
  description,
  titleExtra,
  actions,
  children,
  className,
  headerClassName,
}: CenterSectionProps) {
  return (
    <section className={cn("space-y-4", className)}>
      <div className={cn("flex flex-wrap items-start justify-between gap-3", headerClassName)}>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="center-section-title">{title}</h2>
            {titleExtra}
          </div>
          {description ? (
            <p className="max-w-2xl type-footnote text-text-secondary">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export interface CenterStatProps {
  label: string;
  value: ReactNode;
  hint?: string;
  onClick?: () => void;
}

export function CenterStat({ label, value, hint, onClick }: CenterStatProps) {
  const body = (
    <>
      <span className="text-muted-foreground type-caption-1 tracking-wide uppercase">{label}</span>
      <span className="text-2xl font-semibold">{value}</span>
      {hint ? <span className="text-muted-foreground type-caption-1">{hint}</span> : null}
    </>
  );

  const shell = "border-hairline bg-surface-2 flex flex-col gap-1 rounded-lg border p-3 text-left";

  if (!onClick) return <div className={shell}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(shell, "hover:border-primary/50 hover:bg-accent/40 transition-colors")}
    >
      {body}
    </button>
  );
}

export interface CenterKpiCardProps {
  label: string;
  value: ReactNode;
  /** Small muted text rendered right after the value, e.g. "/ 150". */
  suffix?: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  /** 0–100. Renders a thin progress rail under the value. */
  progress?: number;
  /** Highlight chip under the value (e.g. "Action required"). */
  alert?: string;
  /**
   * `hero` is the focal metric of a dashboard (bigger number, more breathing
   * room); `compact` is a supporting metric. Layout only — same data.
   */
  variant?: "default" | "hero" | "compact";
  /** Grid placement supplied by the caller. */
  className?: string;
  onClick?: () => void;
}

export function CenterKpiCard({
  label,
  value,
  suffix,
  hint,
  icon,
  progress,
  alert,
  variant = "default",
  className,
  onClick,
}: CenterKpiCardProps) {
  const hero = variant === "hero";
  const compact = variant === "compact";

  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "text-muted-foreground leading-tight font-medium tracking-[0.12em] uppercase",
            hero ? "type-caption-1" : "max-w-[9rem] text-[0.65rem]",
          )}
        >
          {label}
        </span>
        {icon ? (
          <span
            className={cn(
              "bg-muted text-muted-foreground grid shrink-0 place-items-center rounded-lg",
              hero ? "size-10" : "size-7",
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "leading-none font-semibold tracking-tight tabular-nums",
            hero ? "text-5xl sm:text-6xl" : compact ? "text-2xl" : "text-3xl",
          )}
        >
          {value}
        </span>
        {suffix ? (
          <span className={cn("text-muted-foreground", hero ? "type-callout" : "type-subheadline")}>
            {suffix}
          </span>
        ) : null}
      </div>
      {typeof progress === "number" ? (
        <div className={cn("bg-muted w-full overflow-hidden rounded-full", hero ? "h-2" : "h-1.5")}>
          <div
            className="bg-primary h-full rounded-full transition-[width]"
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>
      ) : null}
      {alert ? (
        <span className="text-destructive bg-destructive/10 inline-flex w-fit items-center rounded-md px-1.5 py-0.5 text-[0.6rem] font-semibold tracking-[0.1em] uppercase">
          {alert}
        </span>
      ) : null}
      {hint ? (
        <span className={cn("text-muted-foreground", hero ? "type-subheadline" : "type-caption-1")}>
          {hint}
        </span>
      ) : null}
    </>
  );

  const shell = cn(
    "bg-surface-2 border-hairline flex flex-col rounded-xl border text-left",
    hero
      ? "gap-4 p-6 justify-center min-h-[10rem]"
      : compact
        ? "gap-1.5 p-3 min-h-[5.5rem]"
        : "gap-3 p-4 min-h-[7.5rem]",
    className,
  );

  if (!onClick) return <div className={shell}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(shell, "hover:border-primary/50 hover:bg-accent/30 transition-colors")}
    >
      {body}
    </button>
  );
}

export interface CenterFilterChip<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export interface CenterFilterChipsProps<T extends string> {
  label: string;
  value: T;
  chips: readonly CenterFilterChip<T>[];
  onChange: (next: T) => void;
}

export function CenterFilterChips<T extends string>({
  label,
  value,
  chips,
  onChange,
}: CenterFilterChipsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
      {chips.map((chip) => {
        const active = chip.value === value;
        return (
          <Button
            key={chip.value}
            type="button"
            role="tab"
            aria-selected={active}
            size="sm"
            variant={active ? "default" : "outline"}
            className="relative h-8 rounded-full px-3.5 type-footnote"
            onClick={() => onChange(chip.value)}
          >
            {chip.label}
            {typeof chip.count === "number" && chip.count > 0 ? (
              <span className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-orange-500 px-1 text-[0.6rem] font-semibold text-white tabular-nums">
                {chip.count}
              </span>
            ) : null}
          </Button>
        );
      })}
    </div>
  );
}

export interface CenterEmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export function CenterEmptyState({ title, description, action }: CenterEmptyStateProps) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
        <p className="font-medium">{title}</p>
        {description ? (
          <p className="max-w-2xl type-footnote text-text-secondary">{description}</p>
        ) : null}
        {action ? <div className="pt-2">{action}</div> : null}
      </CardContent>
    </Card>
  );
}
