// Compact, read-only participation display for the Players table.
//
// Player master data and registration history stay separate concepts: this
// cell only reads registration rows resolved server-side.

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { TableCell } from "@/components/ui/table";
import {
  EMPTY_PARTICIPATION,
  formatParticipation,
  formatParticipationDate,
  participationStatusLabel,
  type ParticipationSummary,
} from "@/lib/registration/participation";

export interface PlayerParticipationCellsProps {
  playerName: string;
  summary?: ParticipationSummary | undefined;
  loading?: boolean;
}

function History({ playerName, summary }: { playerName: string; summary: ParticipationSummary }) {
  return (
    <div className="space-y-3">
      <p className="type-subheadline font-medium">Participation history</p>
      <p className="text-muted-foreground type-caption-1">{playerName}</p>
      <ul className="max-h-72 space-y-3 overflow-y-auto">
        {summary.entries.map((entry) => {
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
      </ul>
    </div>
  );
}

/** Renders the two table cells: Registration and Participation. */
export function PlayerParticipationCells({
  playerName,
  summary,
  loading,
}: PlayerParticipationCellsProps) {
  const data = summary ?? EMPTY_PARTICIPATION;

  if (loading && !summary) {
    return (
      <>
        <TableCell className="text-muted-foreground type-subheadline">…</TableCell>
        <TableCell className="text-muted-foreground hidden type-subheadline sm:table-cell">
          …
        </TableCell>
      </>
    );
  }

  if (data.total === 0) {
    return (
      <>
        <TableCell className="text-muted-foreground type-subheadline">—</TableCell>
        <TableCell className="text-muted-foreground hidden type-subheadline sm:table-cell">
          No registrations
        </TableCell>
      </>
    );
  }

  const trigger = (label: string, className: string) => (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="link"
          className={`h-auto justify-start p-0 text-left type-subheadline font-normal ${className}`}
          aria-label={`Participation history for ${playerName}`}
        >
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <History playerName={playerName} summary={data} />
      </PopoverContent>
    </Popover>
  );

  return (
    <>
      <TableCell className="type-subheadline">
        <div className="flex flex-col items-start gap-0.5">
          <span className="font-mono">{data.primaryNumber ?? "Not issued yet"}</span>
          {data.extraCount > 0
            ? trigger(`+${data.extraCount} more`, "text-muted-foreground")
            : null}
          <span className="text-muted-foreground type-caption-1 sm:hidden">
            {formatParticipation(data)}
          </span>
        </div>
      </TableCell>
      <TableCell className="hidden type-subheadline sm:table-cell">
        {trigger(formatParticipation(data), "")}
      </TableCell>
    </>
  );
}
