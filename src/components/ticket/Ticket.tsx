// Reusable digital ticket primitives.
//
// Presentation only — no data fetching, no domain knowledge. Everything is
// driven by props so the same shell can back a registration confirmation, a
// tournament entry pass, a round entry pass, a pairing confirmation or a
// certificate without another redesign.
//
// The perforation is a real layout element: `TicketPerforation` draws the two
// punched notches plus the dashed tear line between the head and the stub.

import * as React from "react";

import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

export interface TicketProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Disables the entrance animation (used by the PNG/print snapshot). */
  animate?: boolean;
}

/**
 * The ticket body. Fluid down to 320px, capped so it keeps boarding-pass
 * proportions on tablet and desktop.
 */
export const Ticket = React.forwardRef<HTMLDivElement, TicketProps>(function Ticket(
  { className, animate = true, children, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(
        "ticket-surface relative mx-auto w-full max-w-md overflow-hidden rounded-3xl",
        animate && "ticket-enter",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
});

/** Head / stub separator: punched notches plus a dashed tear line. */
export function TicketPerforation({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("relative h-8", className)}>
      <span className="ticket-notch ticket-notch-left" />
      <span className="ticket-notch ticket-notch-right" />
      <span className="ticket-tear" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Header                                                              */
/* ------------------------------------------------------------------ */

export interface TicketBrandProps {
  /** Organizer or tournament logo URL; a monogram is shown when absent. */
  logoUrl?: string | null;
  /** Primary brand line (organizer or tournament). */
  name: string;
  /** Small uppercase line above the name. */
  eyebrow?: string;
}

export function TicketBrand({ logoUrl, name, eyebrow }: TicketBrandProps) {
  const monogram = name.trim().charAt(0).toUpperCase() || "T";
  return (
    <div className="flex min-w-0 items-center gap-3">
      {logoUrl ? (
        <img
          src={logoUrl}
          alt=""
          className="border-border size-9 shrink-0 rounded-xl border object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="bg-muted text-muted-foreground grid size-9 shrink-0 place-items-center rounded-xl text-sm font-semibold"
        >
          {monogram}
        </span>
      )}
      <span className="min-w-0">
        {eyebrow ? (
          <span className="text-muted-foreground block text-[10px] font-medium tracking-[0.18em] uppercase">
            {eyebrow}
          </span>
        ) : null}
        <span className="block truncate text-sm font-semibold">{name}</span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

export function TicketSection({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 sm:px-6", className)} {...props} />;
}

export interface TicketFieldProps {
  label: string;
  /** Rendered value; the field hides itself when this is empty. */
  value?: React.ReactNode;
  /** Right-align the field (used for the second grid column). */
  align?: "start" | "end";
  /** Single-line value: truncate with an ellipsis instead of wrapping. */
  truncate?: boolean;
  className?: string;
}

export function TicketField({
  label,
  value,
  align = "start",
  truncate = false,
  className,
}: TicketFieldProps) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className={cn("min-w-0 space-y-1", align === "end" && "text-right", className)}>
      <dt className="text-muted-foreground text-[10px] font-medium tracking-[0.16em] uppercase">
        {label}
      </dt>
      <dd
        className={cn(
          "text-sm leading-snug font-semibold",
          truncate ? "truncate" : "break-words",
          align === "end" && !truncate && "flex justify-end",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** Two-column field grid: left column left-aligned, right column right-aligned. */
export function TicketFieldGrid({ className, ...props }: React.HTMLAttributes<HTMLDListElement>) {
  return (
    <dl className={cn("grid grid-cols-2 items-start gap-x-4 gap-y-4", className)} {...props} />
  );
}

export type TicketBadgeTone = "success" | "pending" | "danger" | "neutral";

const TONE_CLASSES: Record<TicketBadgeTone, string> = {
  success: "bg-success/15 text-success border-success/30",
  pending: "bg-warning/15 text-warning border-warning/30",
  danger: "bg-destructive/15 text-destructive border-destructive/30",
  neutral: "bg-muted text-muted-foreground border-border",
};

export function TicketBadge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: TicketBadgeTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.08em] uppercase",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
