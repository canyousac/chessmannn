# ADR 0003: Standings Are Derived, Never Stored

- Status: Accepted
- Date: 2026-07-29

## Context

Chess tournament standings depend on cumulative scores and several tiebreak systems (Median, Solkoff, Cumulative, Cumulative-Opp, Sonnenborn-Berger, Most Blacks, Head-to-Head). Configurable tiebreak order per tournament means the same raw facts can produce different orderings.

Caching computed standings creates two hazards: (1) stale rows after result edits or undo, and (2) divergence between "what the DB says" and "what the algorithm says".

## Decision

The database stores only raw, minimal facts:

- `players`
- `tournament_players` (roster + a few pairing-engine inputs like `has_received_bye`, `num_black_games` — recomputable from `player_round_state` if lost)
- `rounds`
- `pairings`
- `results`
- `player_round_state` (per-round color, opponent, result, floated flag)

Scores, tiebreak values, and standings are computed on read by pure functions in `src/lib/tiebreaks/` and served by `services/standing/standings.functions.ts`. No `standings` table, no cached tiebreak columns.

## Consequences

- Every standings read runs the calculation. For plausible tournament sizes (≤ few hundred players, ≤ ~20 rounds) this is trivially fast in Postgres + TS.
- Undo and result edits are automatically consistent — no invalidation logic needed.
- If future scale demands caching, it will be a materialized view or a derived read model, added deliberately with its own ADR.
- Realtime clients recompute standings from freshly-invalidated raw data.
