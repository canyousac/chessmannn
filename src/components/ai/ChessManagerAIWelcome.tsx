import { ChessManagerAIAvatar } from "./ChessManagerAIMessage";

/** First assistant bubble shown before any question. */
export function ChessManagerAIWelcome() {
  return (
    <div className="sa-msg">
      <ChessManagerAIAvatar />
      <div className="sa-bub">
        <p>Hi! Ask me about this tournament (standings, pairings, tiebreaks) or about chess.</p>
      </div>
    </div>
  );
}
