// Desktop-only event summary card shown beside the hero banner.
//
// Presentation only: rows, price and CTA state are supplied by the route from
// existing event/tournament data. The button re-enters the existing
// registration flow (the Available Tournaments list) — no new payment path.

import { Button } from "@/components/ui/button";
import type { EventInformationRow } from "./EventInformationPanel";

export interface EventSummaryCardProps {
  rows: readonly EventInformationRow[];
  /** Formatted price, e.g. "₹199" or "From ₹199". Omitted when unknown. */
  price?: string | null;
  /** Short line under the price, e.g. "Registration starts from". */
  priceHint?: string | null;
  ctaLabel: string;
  onCta: () => void;
  ctaDisabled?: boolean;
  /** Shown when registration is not open. */
  note?: string | null;
}

export function EventSummaryCard({
  rows,
  price,
  priceHint,
  ctaLabel,
  onCta,
  ctaDisabled = false,
  note,
}: EventSummaryCardProps) {
  if (rows.length === 0 && !price) return null;

  return (
    <aside
      aria-label="Event information"
      className="bg-card desk:sticky desk:top-20 rounded-xl border p-5 shadow-sm"
    >
      {rows.length > 0 ? (
        <ul className="space-y-3.5">
          {rows.map((row) => (
            <li key={row.key} className="flex min-w-0 items-start gap-3">
              <row.icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-medium break-words">{row.value}</span>
                {row.hint ? (
                  <span className="text-foreground/80 mt-0.5 block text-xs whitespace-pre-line">
                    {row.hint}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {price ? (
        <>
          <hr className="my-4 border-t" />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xl font-medium">{price}</p>
              {priceHint ? <p className="text-muted-foreground text-xs">{priceHint}</p> : null}
            </div>
            <Button
              type="button"
              variant="register"
              size="pill"
              className="shrink-0"
              disabled={ctaDisabled}
              onClick={onCta}
            >
              {ctaLabel}
            </Button>
          </div>
        </>
      ) : null}

      {note ? <p className="text-muted-foreground mt-3 text-xs">{note}</p> : null}
    </aside>
  );
}
