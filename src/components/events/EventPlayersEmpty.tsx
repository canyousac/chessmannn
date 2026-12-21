import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import illustration from "@/assets/event-players-empty.png";

interface Props {
  onAddPlayer?: () => void;
  /**
   * The exact player-adding control the section header already uses
   * (<AddPlayerMenu>). When supplied it is rendered as-is, so the empty state
   * can never offer a different — or fewer — actions than the real header.
   */
  action?: ReactNode;
  title?: string;
  description?: string;
}

export function EventPlayersEmpty({
  onAddPlayer,
  action,
  title = "No players yet",
  description = "A new event, a fresh field.",
}: Props) {
  return (
    <div className="flex flex-col items-center px-4 py-8 text-center sm:py-10">
      <img
        src={illustration}
        alt=""
        loading="lazy"
        width={992}
        height={672}
        className="mb-5 h-auto w-64 max-w-full object-contain"
      />
      <h3 className="type-title-3 font-semibold text-foreground">{title}</h3>
      <p className="mt-2 max-w-sm type-footnote text-text-secondary">{description}</p>
      {action ? (
        <div className="mt-5 flex w-full justify-center">{action}</div>
      ) : onAddPlayer ? (
        <Button onClick={onAddPlayer} className="mt-5 min-h-11 rounded-full px-5">
          <Plus className="mr-2 size-4" aria-hidden="true" />
          Add player
        </Button>
      ) : null}
    </div>
  );
}
