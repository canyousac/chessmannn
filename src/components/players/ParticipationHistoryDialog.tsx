// Read-only participation history for one player, shown from the Players table.
// Reads only the already-resolved registration rows.

import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import {
  formatParticipation,
  formatParticipationDate,
  participationStatusLabel,
  type ParticipationSummary,
} from "@/lib/registration/participation";

export interface ParticipationHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playerName: string;
  summary: ParticipationSummary | undefined;
}

export function ParticipationHistoryDialog({
  open,
  onOpenChange,
  playerName,
  summary,
}: ParticipationHistoryDialogProps) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Participation history"
      description={`${playerName}${summary ? ` · ${formatParticipation(summary)}` : ""}`}
      className="max-h-[80vh] overflow-y-auto sm:max-w-md"
    >
      <ul className="space-y-3 pb-1">
        {(summary?.entries ?? []).map((entry) => {
          const date = formatParticipationDate(entry.date);
          return (
            <li
              key={entry.registration_id}
              className="border-border border-t pt-3 first:border-0 first:pt-0"
            >
              <p className="type-subheadline font-medium break-words">{entry.name ?? "Untitled"}</p>
              <p className="text-muted-foreground type-caption-1">
                {entry.scope === "tournament" ? "Tournament" : "Event"}
                {date ? ` · ${date}` : ""}
              </p>
              <p className="type-caption-1">
                Registration:{" "}
                <span className="font-mono">{entry.registration_number ?? "Not issued yet"}</span>
              </p>
              <p className="text-muted-foreground type-caption-1">
                Status: {participationStatusLabel(entry.status)}
              </p>
            </li>
          );
        })}
        {(summary?.entries.length ?? 0) === 0 ? (
          <li className="text-muted-foreground type-subheadline">No registrations yet.</li>
        ) : null}
      </ul>
    </ResponsiveDialog>
  );
}
