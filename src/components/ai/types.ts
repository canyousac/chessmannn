import type { AIResponseBlock } from "@/lib/ai/blocks";

// ChessManager AI — shared types (Phase 1: UI only).

export type PublicTournamentAIPage = "standings" | "pairings" | "players";

/** Context the public page hands to the assistant. Public data only; sent to the AI endpoint. */
export type PublicTournamentAIContext = {
  tournamentId: string;
  tournamentName?: string;
  currentPage?: PublicTournamentAIPage;
};

/** Public event page context. The server re-resolves the event from the slug. */
export type PublicEventAIContext = {
  contextType: "event";
  eventSlug: string;
  eventName: string;
  /** Public tournaments for suggestions only; never trusted by the server. */
  tournaments: { name: string; status: string }[];
};

export type SquareAIContext = PublicTournamentAIContext | PublicEventAIContext;

export const isEventAIContext = (c: SquareAIContext): c is PublicEventAIContext =>
  "contextType" in c && c.contextType === "event";

export type ChessManagerAIRole = "user" | "assistant";

export type ChessManagerAIMessage = {
  id: string;
  role: ChessManagerAIRole;
  content: string;
  /** Native presentation blocks derived from public tool data (assistant only). */
  blocks?: AIResponseBlock[];
};

export type ChessManagerAIAnswer = { reply: string; blocks?: AIResponseBlock[] };

export type ChessManagerAIStatus = "idle" | "loading" | "error";

/**
 * The single seam the UI talks to. Phase 1 ships a mock; a later phase swaps
 * in a client for `/api/public/ai/chat` with the same signature.
 */
export type ChessManagerAIResponder = (input: {
  question: string;
  history: readonly ChessManagerAIMessage[];
  context: SquareAIContext;
}) => Promise<string | ChessManagerAIAnswer>;
