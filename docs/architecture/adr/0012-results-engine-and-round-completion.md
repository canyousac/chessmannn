# ADR-0012 — Results Engine and Round Completion

Status: Accepted
Date: 2026-07-29
Phase: 9

## Context

Phase 8 finalised the pairing engine. Phase 9 turns pairings into recorded
match facts and closes each round. Standings, tie-breaks, and public
pages are out of scope and remain derived (ADR-0004).

`gambit-pairing-main` is reference-only. Business rules were verified
against it but its architecture was not carried over.

## Decision

1. **Two dedicated services**:
   - `src/services/result/results.functions.ts` — `recordResult`,
     `bulkRecordResults`, `clearResult`.
   - `src/services/round/completion.functions.ts` — `completeRound` plus
     the `isRoundFullyResulted` pure helper.

   `src/services/round/rounds.functions.ts` re-exports these to preserve
   the existing PairingProvider / Round Management call sites.

2. **Result validation** is deterministic and shared client+server via
   `results.schema.ts` (`validateResultForPairing`). Rules:
   - `bye` result_code is legal only on `is_bye` pairings.
   - Bye pairings accept `bye` or `unplayed` only.
   - Played pairings require both `white_player_id` and `black_player_id`.
   - `result_code` must be an enum member (Postgres `result_code` type).
   - The pairing must belong to a published round in `in_progress` phase.
   - Completed rounds are locked; edits require unpublish (already
     forbidden once any result exists).

3. **`white_score` is derived** from `result_code` via
   `whiteScoreFor(...)`; the two are never allowed to diverge.

4. **Round completion** requires every pairing to carry a result row and
   transitions the round to `completed` while advancing
   `tournaments.current_round`. Idempotency is enforced by refusing to
   complete a round that is already completed.

5. **Audit logging** goes through a new SECURITY DEFINER function
   `public.log_history_event(tournament_id, event_type, payload)`. This
   fills a genuine gap: `history_log` grants inserts to `service_role`
   only, but the app runs server functions under the signed-in user's
   RLS context. The function is gated by `can_write_tournament(...)`, so
   only tournament admins can log events for a given tournament. Audit
   write failures never abort the primary write — they are logged and
   swallowed.

6. **Bulk entry** is supported through `bulkRecordResults`. It validates
   the whole batch (unique pairings, in-round, per-pairing legality)
   before touching the database, so a single bad entry rejects the
   entire batch.

## Consequences

- The Result Engine has one entry point per action, easy to test.
- The database schema is unchanged except for one additive function
  (audit gap fix); no table, column, enum, or policy changes.
- `PairingProvider` and Round Management APIs are untouched.
- Standings tables/mviews/services are still absent by design.
- Administrator overrides (arbitrary edit of a completed round) are a
  future hook: `clearResult` deliberately requires a non-completed round
  and manual override belongs in a later phase.

## Alternatives Considered

- **Insert audit rows directly with `service_role` in a helper module**:
  rejected — `SUPABASE_SERVICE_ROLE_KEY` is not provisioned for this
  deployment and admin clients bypass RLS entirely, which we do not
  want for tournament-scoped writes.
- **Client-only validation**: rejected — Phase 3 RLS gives us
  server-side authority; validation runs on both sides.
- **Storing `white_score` as user input**: rejected — derived-from-code
  eliminates a whole class of bugs.
