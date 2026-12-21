// Compact card shell shared by every Branding section.
//
// Presentation only: it renders a dense header (icon, title, description,
// optional trailing control) and can collapse its body. No data, no mutations.

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

export interface BrandingSectionProps {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  /** Rendered at the end of the header row (toggle, badge, …). */
  trailing?: ReactNode;
  /** When true the body is hidden behind a chevron toggle. */
  collapsible?: boolean;
  defaultOpen?: boolean;
  children?: ReactNode;
  className?: string;
}

export function BrandingSection({
  title,
  description,
  icon,
  trailing,
  collapsible = false,
  defaultOpen = false,
  children,
  className,
}: BrandingSectionProps) {
  const [open, setOpen] = useState(collapsible ? defaultOpen : true);
  const bodyId = useId();
  const expanded = collapsible ? open : true;

  const header = (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div className="min-w-0">
        <h3 className="flex min-w-0 items-center gap-1.5 type-footnote font-semibold tracking-tight">
          {icon ? <span className="shrink-0 text-muted-foreground">{icon}</span> : null}
          <span className="truncate">{title}</span>
        </h3>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {trailing}
        {collapsible ? (
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 text-muted-foreground transition-transform",
              expanded ? "rotate-0" : "-rotate-90",
            )}
          />
        ) : null}
      </div>
    </div>
  );

  return (
    <section
      className={cn("rounded-xl border border-hairline bg-surface-0 px-4 py-3.5", className)}
      data-open={expanded ? "true" : "false"}
    >
      {collapsible ? (
        <button
          type="button"
          className="w-full text-left"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
        >
          {header}
        </button>
      ) : (
        header
      )}

      {description ? (
        <p className="mt-1 type-caption-1 leading-relaxed text-muted-foreground">{description}</p>
      ) : null}

      {expanded && children ? (
        <div id={bodyId} className="mt-3.5 space-y-3.5">
          {children}
        </div>
      ) : null}
    </section>
  );
}
