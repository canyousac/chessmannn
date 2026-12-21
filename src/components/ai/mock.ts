// Local mock responder for Phase 1. Replace with the real API client later;
// the UI only depends on the `ChessManagerAIResponder` signature.

import type { ChessManagerAIResponder, PublicTournamentAIPage } from "./types";

export const SUGGESTED_QUESTIONS = [
  "Who is leading?",
  "Show Round 3 pairings",
  "How many players are there?",
  "What is castling?",
  "What is a fork?",
  "How does Swiss pairing work?",
] as const;

export const PAGE_SUGGESTED_QUESTIONS: Record<PublicTournamentAIPage, readonly string[]> = {
  standings: ["Who is leading?", "Show top 5", "Who is undefeated?", "Latest round results"],
  pairings: [
    "Who is playing on board 1?",
    "Who is playing next?",
    "What are the current pairings?",
    "What round is this?",
  ],
  players: [
    "How many players are there?",
    "Who is registered?",
    "Is this player playing?",
    "Who are the top-rated players?",
  ],
};

const TOURNAMENT_PREVIEW =
  "AI tournament data will be connected in a later phase. For now, this is a UI preview.";

const ANSWERS: { match: RegExp; answer: string }[] = [
  {
    match: /castl/i,
    answer:
      "Castling is a special chess move involving the king and rook. It helps protect the king and develop the rook.",
  },
  {
    match: /\bfork/i,
    answer:
      "A fork is a tactic where one piece attacks two or more enemy pieces at the same time, so the opponent can usually save only one.",
  },
  {
    match: /swiss/i,
    answer:
      "In a Swiss system, players are paired each round against opponents with a similar score, without meeting the same opponent twice, while colours are balanced.",
  },
  { match: /lead|pairing|round|player|standing|rank|score/i, answer: TOURNAMENT_PREVIEW },
];

const FALLBACK = "AI responses will be connected in a later phase.";

export const mockResponder: ChessManagerAIResponder = async ({ question }) => {
  await new Promise((resolve) => setTimeout(resolve, 700 + Math.random() * 500));
  return ANSWERS.find((entry) => entry.match.test(question))?.answer ?? FALLBACK;
};
