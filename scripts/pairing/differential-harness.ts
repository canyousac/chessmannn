/**
 * Dev-only differential harness (Phase 16.1, P2).
 *
 * Generates a full tournament with `DutchSwissProvider`, writes each round as a
 * FIDE TRF-compatible file, and — when a `bbpPairings` binary is available —
 * runs it over the same input and diffs the two rounds board by board.
 *
 * This is an *offline oracle*, never part of the app: bbpPairings is a native
 * CLI and cannot run on the serverless runtime (ADR-0022). Nothing here is
 * imported by production code.
 *
 *   bunx vite-node scripts/pairing/differential-harness.ts -- --players 100 --rounds 9
 *   BBP_BIN=/usr/local/bin/bbpPairings bunx vite-node scripts/pairing/differential-harness.ts
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { DutchSwissProvider, type PairingCandidate } from "../../src/lib/pairing";
import {
  buildPairingCandidates,
  type HistoryRound,
} from "../../src/services/round/pairing-history";

interface Options {
  players: number;
  rounds: number;
  outDir: string;
  binary: string | undefined;
}

function parseOptions(argv: string[]): Options {
  const read = (flag: string, fallback: number) => {
    const i = argv.indexOf(`--${flag}`);
    return i >= 0 && argv[i + 1] ? Number(argv[i + 1]) : fallback;
  };
  return {
    players: read("players", 100),
    rounds: read("rounds", 9),
    outDir: join(process.cwd(), ".differential"),
    binary: process.env["BBP_BIN"],
  };
}

function roster(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    player_id: `p${String(i + 1).padStart(4, "0")}`,
    name: `Player ${i + 1}`,
    rating: 2400 - (i % 800),
    seed: i + 1,
    has_received_bye: false,
    is_active: true,
  }));
}

/** FIDE TRF16: one 001 line per player, with one result triple per played round. */
function toTrf(
  candidates: PairingCandidate[],
  history: HistoryRound[],
  totalRounds: number,
): string {
  const index = new Map(candidates.map((c, i) => [c.player_id, i + 1] as const));
  const lines = [`012 Differential harness`, `062 ${candidates.length}`, `XXR ${totalRounds}`];

  for (const c of candidates) {
    const id = index.get(c.player_id)!;
    const cells: string[] = [];
    for (const round of history) {
      const board = round.pairings.find(
        (p) => p.white_player_id === c.player_id || p.black_player_id === c.player_id,
      );
      if (!board) {
        cells.push("  0000 - Z");
        continue;
      }
      if (board.is_bye) {
        cells.push("  0000 - U");
        continue;
      }
      const isWhite = board.white_player_id === c.player_id;
      const opponent = isWhite ? board.black_player_id : board.white_player_id;
      const won = isWhite ? board.result_code === "1-0" : board.result_code === "0-1";
      const drawn = board.result_code === "0.5-0.5";
      const score = won ? "1" : drawn ? "=" : "0";
      cells.push(
        `  ${String(index.get(opponent!) ?? 0).padStart(4, "0")} ${isWhite ? "w" : "b"} ${score}`,
      );
    }
    lines.push(
      `001 ${String(id).padStart(4, " ")}      ${c.name.padEnd(33).slice(0, 33)}` +
        `${String(c.rating).padStart(4, " ")}      ${c.score.toFixed(1).padStart(4, " ")}` +
        `${String(id).padStart(5, " ")}${cells.join("")}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function runBbp(binary: string, trfPath: string, outPath: string): string[] | null {
  try {
    execFileSync(binary, ["--dutch", trfPath, "-p", outPath], { stdio: "pipe" });
    // bbpPairings writes a count line followed by "<white> <black>" lines,
    // using TRF indices.
    const text = readFileSync(outPath, "utf8");
    return text.trim().split("\n").slice(1);
  } catch (error) {
    console.warn(`bbpPairings failed: ${(error as Error).message}`);
    return null;
  }
}

function main() {
  const options = parseOptions(process.argv.slice(2));
  mkdirSync(options.outDir, { recursive: true });
  const players = roster(options.players);
  const history: HistoryRound[] = [];
  let differences = 0;

  for (let round = 1; round <= options.rounds; round++) {
    const candidates = buildPairingCandidates(players, history);
    const started = performance.now();
    const proposal = DutchSwissProvider.generate({
      tournament_id: "differential",
      round_number: round,
      candidates,
      allow_repeat_opponents: false,
      total_rounds: options.rounds,
    });
    const elapsed = performance.now() - started;

    const trfPath = join(options.outDir, `round-${round}.trf`);
    writeFileSync(trfPath, toTrf(candidates, history, options.rounds));

    const index = new Map(candidates.map((c, i) => [c.player_id, i + 1] as const));
    const ours = proposal.pairings
      .filter((p) => !p.is_bye)
      .map((p) => `${index.get(p.white_player_id)} ${index.get(p.black_player_id!)}`);

    let verdict = "bbpPairings not run (set BBP_BIN)";
    if (options.binary) {
      const theirs = runBbp(options.binary, trfPath, join(options.outDir, `round-${round}.out`));
      if (theirs) {
        const same = JSON.stringify([...ours].sort()) === JSON.stringify([...theirs].sort());
        if (!same) differences += 1;
        verdict = same ? "identical" : "DIFFERENT";
      }
    }

    console.log(
      `round ${String(round).padStart(2)} | ${ours.length} boards | ` +
        `bye ${proposal.bye_player_id ?? "-"} | ${elapsed.toFixed(1)}ms | ` +
        `forced repeats ${proposal.metadata?.forced_repeats.length ?? 0} | ` +
        `C.11 relaxed ${proposal.metadata?.relaxed_color_constraints ?? 0} | ${verdict}`,
    );

    history.push({
      round_number: round,
      pairings: proposal.pairings.map((p) => ({
        white_player_id: p.white_player_id,
        black_player_id: p.black_player_id,
        is_bye: p.is_bye,
        result_code: p.is_bye ? "bye" : "1-0",
      })),
    });
  }

  console.log(
    differences === 0
      ? "no differences reported"
      : `${differences} round(s) differ from bbpPairings — inspect .differential/`,
  );
}

main();
