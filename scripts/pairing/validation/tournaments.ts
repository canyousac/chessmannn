/**
 * Phase 16.1.1 — validation corpus (dev-only).
 *
 * Each entry reconstructs the *shape* of a real Swiss event: field size, rating
 * spread, scheduled rounds, and the messy real-world facts (withdrawals, late
 * entries, a player who already holds a bye). Ratings are synthesised from the
 * documented distribution of the corresponding event class; no personal data
 * from a real player list is reproduced here.
 */

import { syntheticRoster, type SimPlayer } from "./simulate";

export interface ValidationTournament {
  label: string;
  category: "small" | "medium" | "large" | "very-large" | "stress";
  totalRounds: number;
  players: SimPlayer[];
  notes: string;
}

function withRatings(n: number, top: number, bottom: number, seedOffset = 0): SimPlayer[] {
  const span = Math.max(top - bottom, 1);
  return Array.from({ length: n }, (_, i) => ({
    player_id: `p${String(i + 1).padStart(4, "0")}`,
    name: `Player ${i + 1}`,
    rating: top - Math.round((span * i) / Math.max(n - 1, 1)) - ((i * 13 + seedOffset) % 25),
    seed: i + 1,
    has_received_bye: false,
    is_active: true,
  }));
}

export const VALIDATION_TOURNAMENTS: ValidationTournament[] = [
  {
    label: "Club championship (9 players, 5 rounds, odd field)",
    category: "small",
    totalRounds: 5,
    players: withRatings(9, 2150, 1320),
    notes: "Odd field every round; exercises bye rotation and C.11 in a tiny pool.",
  },
  {
    label: "Weekend open (24 players, 6 rounds)",
    category: "small",
    totalRounds: 6,
    players: withRatings(24, 2380, 1450),
    notes: "Classic small open; even field, six rounds, dense score groups.",
  },
  {
    label: "Club rapid with withdrawals and a late entry (30 players, 7 rounds)",
    category: "small",
    totalRounds: 7,
    players: withRatings(30, 2290, 1180).map((p, i) => {
      if (i === 3) return { ...p, withdraw_round: 4 };
      if (i === 17) return { ...p, withdraw_round: 6 };
      if (i === 28) return { ...p, entry_round: 2 };
      if (i === 11) return { ...p, has_received_bye: true };
      return p;
    }),
    notes: "Two withdrawals, one late entry, one pre-existing bye holder.",
  },
  {
    label: "State championship (63 players, 7 rounds)",
    category: "medium",
    totalRounds: 7,
    players: withRatings(63, 2520, 1400, 5),
    notes: "Odd medium field; typical national federation weekend schedule.",
  },
  {
    label: "National federation open (80 players, 9 rounds)",
    category: "medium",
    totalRounds: 9,
    players: withRatings(80, 2610, 1500, 11),
    notes: "Nine rounds over an 80-player field; heavy colour pressure late.",
  },
  {
    label: "Large open (151 players, 9 rounds)",
    category: "large",
    totalRounds: 9,
    players: withRatings(151, 2680, 1200, 17).map((p, i) =>
      i % 37 === 0 ? { ...p, withdraw_round: 6 } : p,
    ),
    notes: "Crosses the >50-player simplified-path threshold from round 6.",
  },
  {
    label: "International open (300 players, 9 rounds)",
    category: "large",
    totalRounds: 9,
    players: withRatings(300, 2720, 1100, 23),
    notes: "Upper bound of the 'large' tier.",
  },
  {
    label: "Mass open (501 players, 11 rounds)",
    category: "very-large",
    totalRounds: 11,
    players: withRatings(501, 2750, 1000, 29).map((p, i) =>
      i % 97 === 0 ? { ...p, withdraw_round: 7 } : p,
    ),
    notes: "Odd very-large field with mid-event withdrawals.",
  },
];

export const STRESS_TIERS: ValidationTournament[] = [100, 300, 500, 1000].map((n) => ({
  label: `Stress tier — ${n} players, 9 rounds`,
  category: "stress" as const,
  totalRounds: 9,
  players: syntheticRoster(n),
  notes: "Synthetic stress tier: coverage, duplicates, byes, determinism, performance.",
}));
