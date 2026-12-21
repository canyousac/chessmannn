# Player withdrawal (FIDE-style)

## Rules applied
- FIDE General Handling Rules for Swiss Tournaments: a withdrawn player is not paired in later rounds; results of games already played stand; unplayed rounds are not given invented results.
- FIDE Competition Rules: a recorded result is changed only by the arbiter; forfeits and unplayed games stay distinguishable from played games (existing `forfeit_w` / `forfeit_b` / `unplayed` codes).

## Model (no migration)
The existing `tournament_players.is_active` + `withdrawn_round` columns represent withdrawal. `withdrawn_round` is the first round the player does not take part in. Pairings, results and rounds are never touched.

## Behaviour
- `withdrawPlayer` (players permission) plans with `planWithdrawal` and updates only when `is_active = true`, so repeats are no-ops.
- Open round already paired with the player and no result yet: the arbiter must acknowledge. Unpublished → regenerate that round (generation only admits active players). Published/in progress → the game stays; the arbiter records the result (e.g. forfeit). Nothing is awarded automatically.
- `reinstatePlayer` is the correction path.
- `unenrollPlayer` (Remove from tournament) now refuses when the player has any pairing, because deleting the enrollment dropped them from standings/cross-table and left opponents' games without a listed opponent — the historical-result loss path.
- Standings, cross-table, public pages and exports already read inactive enrollments, so history stays visible.

## Arbiter decisions left open
- Outcome of a published game the withdrawn player will not play (forfeit vs. other).
- Whether a withdrawn player's unplayed rounds count as zero-point unplayed games for tie-breaks follows the tournament's configured tie-break policy.
