import { ChessManagerAIAvatar } from "./ChessManagerAIMessage";

/** Typing indicator inside an assistant bubble. */
export function ChessManagerAILoading() {
  return (
    <div className="sa-msg" role="status" aria-live="polite">
      <ChessManagerAIAvatar />
      <div className="sa-bub">
        <span className="sr-only">Square AI is typing…</span>
        <span className="sa-typing" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
    </div>
  );
}
