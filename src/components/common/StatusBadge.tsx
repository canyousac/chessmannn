import { cn } from "@/lib/utils";
import {
  getStatusDescriptor,
  STATUS_DOT_CLASS,
  STATUS_TONE_CLASS,
  type StatusDomain,
  type StatusTone,
} from "@/lib/design/status";

export type StatusBadgeProps = {
  /** Domain the raw status belongs to; drives the shared colour mapping. */
  domain: StatusDomain;
  status: string;
  /** Override the resolved label (raw domain wording stays the default). */
  label?: string;
  className?: string;
};

/**
 * The single status surface for ChessManager. Colour comes from the shared
 * domain mapping, never from the call site, and the label always ships with it
 * so colour is never the only signal. State change is a 150ms colour
 * transition — no morph, pop or pulse (ANIMATION_GUIDELINES.md registry).
 */
export function StatusBadge({ domain, status, label, className }: StatusBadgeProps) {
  const descriptor = getStatusDescriptor(domain, status);
  const tone: StatusTone = descriptor.tone;

  return (
    <span
      data-status={status}
      data-tone={tone}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 type-label whitespace-nowrap",
        "transition-colors duration-150 ease-[var(--ease-out-ui)]",
        STATUS_TONE_CLASS[tone],
        className,
      )}
    >
      {descriptor.dot && (
        <span
          data-status-dot={status}
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            status === "offline"
              ? "border border-text-muted bg-transparent"
              : STATUS_DOT_CLASS[tone],
            descriptor.live && "status-dot-live",
          )}
          aria-hidden="true"
        />
      )}
      {label ?? descriptor.label}
    </span>
  );
}
