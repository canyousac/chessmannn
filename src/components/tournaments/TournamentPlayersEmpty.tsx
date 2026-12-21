// Illustrated empty state for a tournament with no enrolled players.
//
// This is presentation only: the parent route owns the add/import dialogs and
// passes the callbacks that open them.

import { Plus, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function PlayerAddIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 64"
      fill="none"
      className={cn("h-auto w-28 text-text-muted", className)}
      aria-hidden="true"
    >
      {/* Left player outline */}
      <circle cx="28" cy="18" r="10" stroke="currentColor" strokeWidth="2" />
      <path
        d="M12 56C12 44 20 36 28 36C36 36 44 44 44 56"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Right player outline */}
      <circle cx="92" cy="18" r="10" stroke="currentColor" strokeWidth="2" />
      <path
        d="M76 56C76 44 84 36 92 36C100 36 108 44 108 56"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Highlighted plus between the players */}
      <g className="text-warning">
        <circle
          cx="60"
          cy="32"
          r="17"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray="4 4"
        />
        <path
          d="M60 24V40M52 32H68"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

interface Props {
  onAddPlayer: () => void;
  onImportPlayers: () => void;
}

export function TournamentPlayersEmpty({ onAddPlayer, onImportPlayers }: Props) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-hairline bg-surface-1 px-6 py-12 text-center">
      <PlayerAddIllustration className="mb-5" />
      <p className="type-subheadline font-semibold text-foreground">No players enrolled yet.</p>
      <p className="mt-1 max-w-xs type-subheadline leading-relaxed text-text-secondary">
        Add players individually, or import a CSV/Excel file for bulk enrollment.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="press h-8 px-3.5 type-footnote"
          onClick={onImportPlayers}
        >
          <Upload className="mr-1.5 size-4" aria-hidden="true" />
          Import CSV/Excel
        </Button>
        <Button
          type="button"
          size="sm"
          className="press h-8 px-3.5 type-footnote"
          onClick={onAddPlayer}
        >
          <Plus className="mr-1.5 size-4" aria-hidden="true" />
          Add player
        </Button>
      </div>
    </div>
  );
}
