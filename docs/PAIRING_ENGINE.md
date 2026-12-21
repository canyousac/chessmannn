# Pairing Engine

Status: Living document. Any change to pairing rules or module layout requires an ADR and an update here.

## Goals

- Port the Python Dutch Swiss engine (`gambitpairing/pairing/dutch_swiss.py`, ~3.2k LOC) into small, pure, independently testable TypeScript modules.
- Server always validates any pairing proposal from the client — the engine is a _proposer_, never the authority.
- Achieve output parity with the Python engine on a fixture suite.

## Module Layout (as built, Phase 8)

```
src/lib/pairing/
  types.ts                 // PairingProvider contract, PairingCandidate, RoundPairingProposal
  index.ts                 // provider registry keyed by tournaments.pairing_system
  placeholder-provider.ts  // deterministic stand-in (kept for tests/fallback)
  dutch-swiss-provider.ts  // PairingProvider adapter over the Dutch engine
  dutch/
    types.ts           // EnginePlayer, candidate conversion, FIDE sort order
    py-random.ts       // CPython-compatible MT19937 (deterministic transposition sampling)
    score-groups.ts    // score grouping + BSN assignment
    history.ts         // opponent history, absolute criteria [C1-C3], float tracking
    colors.ts          // colour preference/strength, FIDE 1.6.2 + 5.2 allocation
    bye.ts             // bye selection
    transpositions.ts  // S2 transpositions and resident/MDP exchanges (FIDE 4.2-4.4)
    quality.ts         // quality criteria [C6-C21] and configuration selection
    brackets.ts        // homogeneous / heterogeneous bracket processing, greedy fallback
    patterns.ts        // special round 2/3 arbiter patterns
    engine.ts          // orchestrator + rematch repair pass
    validation.ts      // post-generation invariants (error vs warning)
```

Every module is a pure function set with no I/O, so each is independently testable.

## Contracts (sketch)

```ts
// types.ts
export interface EnginePlayer {
  id: string;
  rating: number;
  score: number;
  colorHistory: ("W" | "B" | null)[];
  opponentIds: (string | null)[];
  results: (number | null)[];
  hasReceivedBye: boolean;
  numBlackGames: number;
  floatHistory: number[];
  isActive: boolean;
}

export interface RoundProposal {
  roundNumber: number;
  pairings: Array<{
    boardNumber: number;
    whiteId: string;
    blackId: string;
    isManual?: boolean;
  }>;
  byePlayerId: string | null;
}

export function pairRound(players: EnginePlayer[], config: EngineConfig): RoundProposal;
```

## Invariants (validation.ts)

Enforced client-side (fast feedback) and server-side (authoritative):

1. Every player id in `pairings` exists in the tournament roster and is active.
2. No player appears on more than one board.
3. Board numbers are unique and 1..N.
4. No pair repeats a prior opponent unless `config.allowRematches`.
5. At most one bye; bye player is active and has not received a bye (unless config overrides).
6. Round number equals `current_round + 1` (or the paired-not-completed round being re-saved).
7. Tournament status is `running`; target round status ∈ `{pending, paired}`.

## USCF Rules Encoded

- Color balance: alternate preferred colors; strong preference beats mild preference.
- Floats: prefer floating the lowest player of an odd score group down; never float the same player two rounds in a row when avoidable.
- Bye: award to the lowest-rated eligible player who has not received a bye; inactive/withdrawn players are ineligible; bye scores as 1.0.

## Tiebreaks

Order comes from `tournaments.tiebreak_order text[]`, default:

```
median → solkoff → cumulative → cumulative-opp → sonnenborn-berger → most-blacks
```

Head-to-head is an internal comparison key applied when two players share all listed tiebreaks and have played each other.

Each tiebreak module is a pure function `(player, allPlayers, tournamentContext) => number`.

## Parity Testing

```
tests/
  fixtures/
    python-output/     // JSON dumps captured from the Python engine on curated tournaments
  parity/              // asserts TS engine output == python-output for each fixture
  unit/                // per-module tests (color-balance, floating, byes, tiebreaks)
  integration/         // server-fn validation & RLS
  e2e/                 // small Playwright flows
```

Parity harness is the acceptance gate for the Swiss-engine phase.

## Non-Goals

- No live-mutation of engine state during a running round.
- No adaptive AI or ML-based pairings.
- No FIDE Dutch (FIDE-specific rules) in v1 — only USCF Dutch Swiss.

## Deviations from the reference engine

The Python reference (`gambitpairing/pairing/dutch_swiss.py`) is the functional
specification, but three defects were found while establishing parity. Each was
fixed in the reference first, fixtures regenerated, and the same fix applied to
the TypeScript port, so parity is exact. See ADR-0011.

1. **Limbo double-append** — heterogeneous brackets returned Limbo players twice,
   duplicating them into the next bracket (self-pairs, repeated boards).
2. **Sticky MDP flag** — moved-down players were detected via an "ever floated"
   flag instead of "moved down into this bracket this round", which classified
   residents as Limbo and duplicated them.
3. **Dropped players / forced rematches** — the greedy fallback silently discarded
   an unpairable player, and the remainder pairing accepted rematches without
   first trying a fresh opponent. Both are fixed, plus a final repair pass that
   swaps opponents between boards to eliminate an otherwise forced rematch.

## Validation severity

`validation.ts` returns issues with `severity`:

- `error` — absolute violations that must never ship: duplicate player, repeat
  opponent, inactive player paired, illegal or duplicated bye, unpaired active
  player, non-sequential board numbers.
- `warning` — relative criteria that can be genuinely unavoidable in small or
  heavily constrained fields, currently colour-preference conflicts (FIDE C4).

The parity suite asserts zero `error` issues on every fixture round.

## Standings and tie-breaks (Phase 10)

Standings are derived from raw facts (players, rounds, pairings, results)
on every read. Nothing is persisted (ADR-0003, ADR-0013).

Pipeline:

```text
raw rows ──► computePlayerStats ──► PlayerStatsMap
                                       │
                                       ├─► tiebreaks/* (pure)
                                       ├─► computeStandings (ranking)
                                       └─► buildCrossTable
```

- `PlayerStats` records per-round outcomes (opponent, colour, score,
  bye/played/pending), running scores, and colour counts.
- Each tie-break is a pure function under `src/services/tiebreaks/`.
  `direct_encounter` (head-to-head) is a comparator applied only when
  the tied cluster has fully met.
- The persisted `tournament.tiebreak_order` uses the finalised DB keys;
  extra rules (`median`, `cumulative_opp`, `progressive`, `most_blacks`)
  are available to the engine for parity with the reference project.
- Cross-table cells share the same `PlayerStatsMap`, keeping standings
  and cross-table always consistent by construction.

## Provider resolution and pairing history (Phase 11.1)

`tournaments.pairing_system` alone selects the provider, server-side:

```text
dutch_swiss  ──► DutchSwissProvider   (src/lib/pairing/dutch/*)
round_robin  ──► RoundRobinProvider   (src/lib/pairing/round-robin/*)
manual       ──► PlaceholderProvider  (operator pairs by hand)
```

`getPairingProvider` no longer routes round robins to the placeholder. Only
`manual` uses it, and an unknown system still falls back to it defensively.

### Regression fixed

`generateRound` previously built its `PairingCandidate[]` with `score: 0`,
`opponents: []` and `colors: []`. Providers are pure functions of their input,
so every round was paired as if it were round 1 — a 6-player event produced the
same boards in R1, R2 and R3.

Round generation now derives the history from persisted rounds through
`buildPairingCandidates` (`src/services/round/pairing-history.ts`), which reuses
`computePlayerStats` so pairing input and standings can never drift apart
(ADR-0003: derived, never stored). It supplies score, opponents, colour history
and byes; `allow_repeat_opponents` is now `false`.

### Round Robin

Behavioural parity with the reference `pairing/round_robin.py`:

- FIDE Berger tables for 3–16 players, verbatim slot ordering.
- Odd fields use the virtual bye slot of the next even size, so the bye
  rotates and no player sits out twice in a cycle.
- Tournament order is the enrolment seeding (seed, rating, name, id).
- Colours follow the table (first slot is White); each pair meets once per
  cycle with a maximum colour imbalance of one.
- Fields outside 3–16 players raise the same error as the reference.

Deviation (documented, additive): the reference exposes a single cycle. Rounds
beyond one cycle repeat the Berger table with reversed colours, which supports
double round robin when `num_rounds` exceeds the cycle length.

### Parity tests

`tests/pairing/round-robin-parity.test.ts` and
`tests/pairing/dutch-swiss-history.test.ts` play complete tournaments with 4, 5,
6, 7, 8, 9 and 11 players (odd fields included) and assert: correct provider
resolution, no repeated opponents, one game or bye per player per round, bye
rotation, colour balance, consecutive board numbers, and distinct pairing sets
on consecutive rounds.

## Round repair passes (Phase 16.1)

`dutch/repair.ts` runs four deterministic passes on every generated round, after
bracket processing and before the proposal leaves the engine. Bracket logic is
untouched, so the ADR-0011 parity fixtures still pass unchanged.

| Pass | Function                | Guarantee                                                        |
| ---- | ----------------------- | ---------------------------------------------------------------- |
| 1    | `enforceRoundCoverage`  | Every active non-bye player is on exactly one board              |
| 2    | `repairRepeatPairings`  | No rematch unless mathematically unavoidable; survivors reported |
| 3    | `avoidNextRoundDeadEnd` | Fields ≤ 12: this round never strands the next one               |
| 4    | `enforceThreeColorRule` | FIDE C.11 hard where a legal orientation exists                  |

The bye is chosen _before_ any pairing path, so an odd field always yields
exactly one bye and an even field none — including the simplified path used
above 50 players from round 6.

### Activated criteria

- **C3 (last round)** — `PairingRequest.total_rounds` is supplied by
  `rounds.functions.ts` from `tournaments.num_rounds` and threaded through the
  bracket layer into `meetsAbsoluteCriteria`.
- **C.19 / C.20 (downfloats)** — `PairingCandidate.float_history` is derived in
  `src/services/round/pairing-history.ts`: a player floated in round R when
  their pre-round score exceeded their opponent's. Derived, never stored
  (ADR-0003).

### Engine diagnostics

`PairingProposal.metadata` is server-side provenance only and is never shown in
the UI:

- `forced_repeats` — rematches with no rematch-free alternative, with reason.
- `relaxed_color_constraints` — boards where both orientations violate C.11.

### Production validator

`validatePairingSet(pairings, eligible, { requireFullCoverage: true })` is
enforced on generation and manual save: no missing player, no duplicate player,
one bye exactly when the field is odd, and the bye assigned to an eligible
player.

## Colour criteria (Phase 16.1.2)

The absolute colour criterion (C.04.3 / Article 1.6.2.1) is enforced in every
round, not just the last — the final-round topscorer exemption (Article 1.7)
still applies. Every fallback path (`pairRemainingPlayers`, `enforceRoundCoverage`,
rematch repair, dead-end avoidance) is colour-aware and relaxes colour legality
only when no legal arrangement of the pool exists; `repairColourConflicts` is a
final deterministic repair pass. Surviving relaxations are reported in
`PairingProposal.metadata.colour_relaxations`. See ADR-0024.

## Real-tournament validation (Phase 16.1.1)

`docs/validation/PAIRING_VALIDATION_REPORT.md` records the round-by-round audit
of the engine over a 12-tournament corpus (9 → 1000 players, incl. withdrawals,
late entries and prior byes) plus synthetic stress tiers.

Dev-only tooling, never imported by the app:

```
scripts/pairing/validation/simulate.ts     // production-path tournament replay
scripts/pairing/validation/audit.ts        // FIDE checklist auditor + determinism signature
scripts/pairing/validation/tournaments.ts  // corpus and stress tiers
scripts/pairing/validation-suite.ts        // CLI, optional --json output
tests/pairing/real-tournament-validation.test.ts // regression suite
```

Confirmed clean across the whole corpus: complete coverage, no duplicates, no
rematches (C1), correct bye allocation with no repeat byes, deterministic output,
and sub-25 ms worst-round performance at 1000 players.

Two open colour defects are documented in §3.1 and §3.2 of the report and are
**not** fixed: the same-absolute-colour-preference exclusion is applied only in
the final round, and the colour-blind terminal fallback can breach C3 on one
final-round board. Their acceptance tests exist as `it.skip` cases in the
regression suite and become the Phase 16.2 exit criteria.
