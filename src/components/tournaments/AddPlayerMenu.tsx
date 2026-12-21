import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDown, Plus } from "lucide-react";

interface Props {
  onAddPlayer: () => void;
  onImportPlayers: () => void;
  /** Enroll players from an existing club (read-only player source). */
  onAddFromClub?: () => void;
  /** Optional extra entry (e.g. pick players that already exist). */
  onAddExisting?: () => void;
  addExistingLabel?: string;
  className?: string;
}

/** Primary player action: add one player, add from a club, or bulk import. */
export function AddPlayerMenu({
  onAddPlayer,
  onImportPlayers,
  onAddFromClub,
  onAddExisting,
  addExistingLabel = "Add existing players",
  className,
}: Props) {
  return (
    <div className={cn("inline-flex min-w-0 shrink-0 items-stretch", className)}>
      <Button
        variant="outline"
        size="sm"
        className="h-10 min-w-0 flex-1 rounded-lg rounded-r-none px-4 font-medium tracking-normal shadow-none sm:h-10 sm:px-4"
        onClick={onAddPlayer}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add player
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-10 w-10 shrink-0 rounded-lg rounded-l-none border-l-0 px-0 tracking-normal shadow-none sm:h-10 sm:px-0"
          >
            <ChevronDown className="size-4" aria-hidden="true" />
            <span className="sr-only">More player options</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onAddPlayer}>Add player</DropdownMenuItem>
          {onAddFromClub ? (
            <DropdownMenuItem onSelect={onAddFromClub}>Add from club</DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={onImportPlayers}>Import players</DropdownMenuItem>
          {onAddExisting ? (
            <DropdownMenuItem onSelect={onAddExisting}>{addExistingLabel}</DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
