import { RotateCcw } from "lucide-react";

import { ChessManagerAIAvatar } from "./ChessManagerAIMessage";

/** Error bubble with a retry action. */
export function ChessManagerAIError({
  message = "Something went wrong. Please try again.",
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="sa-msg" role="alert">
      <ChessManagerAIAvatar />
      <div className="sa-bub sa-error">
        <span>{message}</span>
        {onRetry && (
          <button type="button" onClick={onRetry}>
            <RotateCcw className="size-3.5" aria-hidden="true" /> Try again
          </button>
        )}
      </div>
    </div>
  );
}
