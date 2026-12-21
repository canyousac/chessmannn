import { Swords, User } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Reference empty state for the Rounds tab when a tournament has zero
 * generated rounds. Mirrors the supplied RoundsEmptyStatePage.jsx reference:
 * pairing illustration (two players, dashed connections, amber swords),
 * ROUND 1 pill, centered copy and CTA inside a dashed panel.
 */

function PairingIllustration() {
  return (
    <div className="flex flex-col items-center">
      <div className="flex items-center justify-center gap-1.5">
        <div className="flex size-[46px] shrink-0 items-center justify-center rounded-full border border-border bg-surface-2">
          <User className="size-5 text-text-secondary" aria-hidden="true" />
        </div>

        <svg width="34" height="14" viewBox="0 0 34 14" className="shrink-0" aria-hidden="true">
          <line
            x1="0"
            y1="7"
            x2="34"
            y2="7"
            stroke="currentColor"
            strokeOpacity="0.25"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
        </svg>

        <div className="relative size-[62px] shrink-0">
          <div
            className="absolute rounded-full"
            style={{
              inset: "-14px",
              background:
                "radial-gradient(circle, color-mix(in oklab, var(--warning) 18%, transparent), transparent 70%)",
            }}
            aria-hidden="true"
          />
          <div className="relative flex size-[62px] items-center justify-center rounded-full border-[1.5px] border-warning bg-surface-2">
            <Swords className="size-[26px] text-warning" aria-hidden="true" />
          </div>
        </div>

        <svg width="34" height="14" viewBox="0 0 34 14" className="shrink-0" aria-hidden="true">
          <line
            x1="0"
            y1="7"
            x2="34"
            y2="7"
            stroke="currentColor"
            strokeOpacity="0.25"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
        </svg>

        <div className="flex size-[46px] shrink-0 items-center justify-center rounded-full border border-border bg-surface-2">
          <User className="size-5 text-text-secondary" aria-hidden="true" />
        </div>
      </div>

      <div className="mt-4 rounded-full border border-border bg-surface-2 px-3.5 py-1 type-caption-1 font-semibold tracking-wide text-text-secondary">
        ROUND 1
      </div>
    </div>
  );
}

interface Props {
  ctaLabel: string;
  disabled: boolean;
  onGenerate: () => void;
}

export function RoundsEmptyState({ ctaLabel, disabled, onGenerate }: Props) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-border px-4 pb-9 pt-11 text-center">
      <PairingIllustration />

      <p className="mt-6 type-subheadline font-medium">No rounds yet</p>
      <p className="mt-1 max-w-xs type-footnote text-text-secondary">
        Generate the first round to create pairings for the checked-in players.
      </p>

      <Button
        size="sm"
        className="press mt-5 h-8 px-3.5 type-footnote"
        disabled={disabled}
        onClick={onGenerate}
      >
        {ctaLabel}
      </Button>
    </div>
  );
}
