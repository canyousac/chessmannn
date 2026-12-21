import { FolderPlus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";

function TournamentBracketIllustration() {
  return (
    <svg
      width="260"
      viewBox="0 0 240 170"
      className="max-w-full"
      role="img"
      aria-labelledby="bracket-title bracket-desc"
    >
      <title id="bracket-title">Illustration of an empty tournament bracket</title>
      <desc id="bracket-desc">
        A single-elimination bracket with four empty player slots converging through two rounds to a
        trophy, representing no tournaments yet.
      </desc>

      <g fill="none" stroke="currentColor" strokeWidth="1.5" className="text-border">
        <rect x="14" y="20" width="50" height="16" rx="3" />
        <rect x="14" y="50" width="50" height="16" rx="3" />
        <rect x="14" y="90" width="50" height="16" rx="3" />
        <rect x="14" y="120" width="50" height="16" rx="3" />
        <polyline points="64,28 84,28 84,58 64,58" />
        <line x1="84" y1="43" x2="104" y2="43" />
        <polyline points="64,98 84,98 84,128 64,128" />
        <line x1="84" y1="113" x2="104" y2="113" />
        <rect x="104" y="35" width="50" height="16" rx="3" />
        <rect x="104" y="105" width="50" height="16" rx="3" />
      </g>

      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-text-muted">
        <line x1="22" y1="28" x2="46" y2="28" />
        <line x1="22" y1="58" x2="46" y2="58" />
        <line x1="22" y1="98" x2="46" y2="98" />
        <line x1="22" y1="128" x2="46" y2="128" />
        <line x1="112" y1="43" x2="136" y2="43" />
        <line x1="112" y1="113" x2="136" y2="113" />
      </g>

      <g fill="none" stroke="currentColor" strokeWidth="1.5" className="text-warning">
        <polyline points="154,43 174,43 174,113 154,113" />
        <line x1="174" y1="78" x2="188" y2="78" />
        <circle cx="206" cy="78" r="18" />
      </g>

      <g fill="currentColor" className="text-warning">
        <polygon points="198,70 214,70 210,82 202,82" />
        <rect x="203" y="82" width="6" height="4" />
        <rect x="200" y="86" width="12" height="3" rx="1" />
      </g>
    </svg>
  );
}

export function TournamentsFirstUseEmpty({
  onNewEvent,
  onAddTournament,
}: {
  onNewEvent: () => void;
  onAddTournament: () => void;
}) {
  return (
    <section className="flex flex-col items-center px-4 py-10 text-center">
      <TournamentBracketIllustration />

      <h2 className="mt-5 text-[17px] font-medium text-foreground">Set up your first tournament</h2>
      <p className="mt-1.5 max-w-xs type-subheadline leading-relaxed text-text-secondary">
        Create a standalone tournament, or start an event first if you&apos;re planning to run
        several together.
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-10 gap-2 rounded-lg px-3 text-primary type-subheadline"
          onClick={onNewEvent}
        >
          <FolderPlus className="size-4" aria-hidden="true" />
          New event
        </Button>
        <Button
          type="button"
          className="h-10 gap-2 rounded-lg px-3 type-subheadline"
          onClick={onAddTournament}
          data-tour="create-tournament"
        >
          <Plus className="size-4" aria-hidden="true" />
          New tournament
        </Button>
      </div>
    </section>
  );
}
