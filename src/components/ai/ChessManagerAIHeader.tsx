import * as DialogPrimitive from "@radix-ui/react-dialog";
import { RotateCcw, X } from "lucide-react";

import { SquareAiLogo } from "./SquareAiLogo";

export function ChessManagerAIHeader({
  tournamentName,
  subtitle = "Tournament & chess assistant",
  onNewChat,
}: {
  tournamentName?: string;
  subtitle?: string;
  onNewChat?: () => void;
}) {
  return (
    <>
      <header className="sa-head">
        <SquareAiLogo round className="size-[46px]" />
        <div className="sa-head-text">
          <DialogPrimitive.Title className="sa-title">Square AI</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sa-sub">{subtitle}</DialogPrimitive.Description>
        </div>
        {onNewChat && (
          <button
            type="button"
            className="sa-round"
            onClick={onNewChat}
            aria-label="Start a new chat"
            title="New chat"
          >
            <RotateCcw className="size-[18px]" aria-hidden="true" />
          </button>
        )}
        <DialogPrimitive.Close aria-label="Close Square AI" className="sa-round">
          <X className="size-[18px]" aria-hidden="true" />
        </DialogPrimitive.Close>
      </header>
      {tournamentName && (
        <div className="sa-ctx">
          <span>
            <i aria-hidden="true" />
            {tournamentName}
          </span>
        </div>
      )}
    </>
  );
}
