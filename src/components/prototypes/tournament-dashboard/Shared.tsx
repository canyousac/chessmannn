// Shared presentational primitives for the three dashboard concepts.
// Prototype-only: semantic tokens and existing utilities, no new global CSS.

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { PrototypeSnapshot } from "./data";

export function Metric({
  label,
  value,
  total,
  sub,
  tone = "default",
  className,
}: {
  label: string;
  value: ReactNode;
  total?: ReactNode;
  sub?: string;
  tone?: "default" | "warning" | "danger" | "success";
  className?: string;
}) {
  const toneClass =
    tone === "warning"
      ? "text-warning"
      : tone === "danger"
        ? "text-destructive"
        : tone === "success"
          ? "text-success"
          : "text-foreground";
  return (
    <div className={cn("min-w-0", className)}>
      <div className="type-label text-muted-foreground">{label}</div>
      <div className={cn("mt-1 flex items-baseline gap-1", toneClass)}>
        <span className="tabular text-xl leading-7 font-semibold">{value}</span>
        {total !== undefined ? (
          <span className="tabular type-secondary text-muted-foreground">/ {total}</span>
        ) : null}
      </div>
      {sub ? <div className="type-caption text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

export function TournamentStatus({ snapshot }: { snapshot: PrototypeSnapshot }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusBadge domain="tournament" status={snapshot.status} />
      {snapshot.roundPhase ? (
        <StatusBadge
          domain="round"
          status={snapshot.roundPhase}
          label={
            snapshot.currentRound > 0
              ? `Round ${snapshot.currentRound} · ${snapshot.roundPhase.replace("_", " ")}`
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

export function AlertRow({
  alert,
  compact,
}: {
  alert: PrototypeSnapshot["alerts"][number];
  compact?: boolean;
}) {
  const bar =
    alert.tone === "danger"
      ? "bg-destructive"
      : alert.tone === "warning"
        ? "bg-warning"
        : "bg-border";
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-b border-border last:border-b-0",
        compact ? "py-1.5" : "py-2.5",
      )}
    >
      <span className={cn("h-4 w-0.5 shrink-0 rounded-full", bar)} aria-hidden="true" />
      <span className="type-body-strong min-w-0 flex-1 truncate">{alert.label}</span>
      <span className="type-secondary hidden truncate text-muted-foreground @min-[640px]:block">
        {alert.detail}
      </span>
      <button
        type="button"
        className="type-label target-touch press shrink-0 rounded-sm px-2 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        Open
      </button>
    </div>
  );
}

export function ActivityList({
  items,
  compact,
}: {
  items: PrototypeSnapshot["activity"];
  compact?: boolean;
}) {
  return (
    <ul className="divide-y divide-border">
      {items.map((a) => (
        <li key={a.time + a.text} className={cn("flex gap-3", compact ? "py-1.5" : "py-2")}>
          <span className="tabular type-caption w-10 shrink-0 text-muted-foreground">{a.time}</span>
          <span className="type-secondary min-w-0 flex-1 truncate">{a.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function Panel({
  title,
  action,
  children,
  className,
  dense,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  dense?: boolean;
}) {
  return (
    <section
      className={cn("rounded-md border border-border bg-card", dense ? "p-3" : "p-4", className)}
    >
      {title ? (
        <header className="mb-2 flex items-center justify-between gap-2">
          <h2 className="type-h3">{title}</h2>
          {action}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function PrimaryAction({
  label,
  hint,
  size = "lg",
}: {
  label: string;
  hint?: string;
  size?: "lg" | "md";
}) {
  return (
    <div className="min-w-0">
      <button
        type="button"
        className={cn(
          "press w-full rounded-md bg-primary text-primary-foreground shadow-elevation-sm",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none",
          size === "lg"
            ? "min-h-12 px-5 text-base font-semibold"
            : "min-h-11 px-4 text-sm font-semibold",
        )}
      >
        {label}
      </button>
      {hint ? <p className="type-caption mt-1.5 text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function AreaLinks({ areas, dense }: { areas: readonly string[]; dense?: boolean }) {
  return (
    <nav aria-label="Operational areas" className="flex flex-wrap gap-1.5">
      {areas.map((a) => (
        <button
          key={a}
          type="button"
          className={cn(
            "press rounded-sm border border-border bg-background type-label text-foreground",
            "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            dense ? "min-h-9 px-2.5" : "min-h-11 px-3",
          )}
        >
          {a}
        </button>
      ))}
    </nav>
  );
}
