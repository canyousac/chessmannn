// Public visibility pill — the single chip that reports whether an event or
// tournament is reachable through its public URL, and (when a toggle handler is
// supplied) the quickest way to flip that state.
//
// It never shows or changes internal lifecycle values
// (draft/published/running/finished/archived) and never opens a dropdown.

import { Globe, GlobeLock } from "lucide-react";

import { cn } from "@/lib/utils";

interface Props {
  /** True when the entity is reachable through its public URL. */
  isPublic: boolean;
  /** When given, the pill becomes a button that flips public ↔ offline. */
  onToggle?: (next: boolean) => void;
  /** Disables the pill while the change is being saved. */
  pending?: boolean;
  className?: string;
}

export function PublicVisibilityPill({ isPublic, onToggle, pending, className }: Props) {
  const Icon = isPublic ? Globe : GlobeLock;
  const label = isPublic ? "Public" : "Offline";
  const base = cn(
    "inline-flex h-[22px] items-center gap-1.5 rounded-full px-2.5 type-caption-1 font-medium",
    isPublic ? "bg-bg-success text-text-success" : "bg-surface-2 text-text-muted",
    className,
  );
  const content = (
    <>
      <Icon className="size-3" aria-hidden="true" />
      {pending ? "Saving…" : label}
    </>
  );

  if (!onToggle) {
    return (
      <span className={base} data-visibility={isPublic ? "public" : "offline"}>
        {content}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={cn(base, "cursor-pointer transition-opacity hover:opacity-80 disabled:opacity-60")}
      data-visibility={isPublic ? "public" : "offline"}
      aria-pressed={isPublic}
      disabled={pending}
      title={isPublic ? "Public — click to take offline" : "Offline — click to make public"}
      onClick={() => onToggle(!isPublic)}
    >
      {content}
    </button>
  );
}
