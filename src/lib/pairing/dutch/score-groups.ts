/**
 * Module 2 — Score groups and bracket sequence numbers.
 */

import type { EnginePlayer } from "./types";

/** Group players by score, preserving input order inside each group. */
export function groupPlayersByScore(players: EnginePlayer[]): Map<number, EnginePlayer[]> {
  const groups = new Map<number, EnginePlayer[]>();
  for (const p of players) {
    const list = groups.get(p.score);
    if (list) list.push(p);
    else groups.set(p.score, [p]);
  }
  return groups;
}

export function sortedScoresDescending(groups: Map<number, EnginePlayer[]>): number[] {
  return [...groups.keys()].sort((a, b) => b - a);
}

/** FIDE Article 4.1 — assign sequential BSNs where missing or invalid. */
export function ensureBsnAssignments(players: EnginePlayer[]): void {
  players.forEach((p, i) => {
    if (p.bsn == null || p.bsn <= 0) p.bsn = i + 1;
  });
}

/** Force-reassign BSNs for a bracket (done once per bracket, per round). */
export function assignBracketBsns(players: EnginePlayer[]): void {
  players.forEach((p, i) => {
    p.bsn = i + 1;
  });
}
