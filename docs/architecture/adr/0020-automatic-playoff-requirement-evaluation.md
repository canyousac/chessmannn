# ADR-0020: Automatic Playoff Requirement Evaluation

- Status: Accepted
- Date: 2026-07-30
- Phase: 14.3

## Context

A playoff configuration means a tournament *supports* a playoff. It does not
mean a playoff must be played. Until now the organizer decided manually whether
to create a bracket, which is a regulations decision, not an opinion: the
configured tiebreak sequence already answers it.

## Decision

Introduce a thin orchestration layer around the existing engines. No engine is
redesigned and no database migration is required.

### 1. Standings Engine publishes ranking metadata

`StandingsRow` gains `rank_group`, `rank_group_size` and `is_rank_resolved`.
Two players share a `rank_group` only when **every configured tiebreak** leaves
them level. The rating / name fallback still orders the table but never
resolves a rank.

The rank clustering now reuses the same comparison the sort uses (minus the
fallback), so pairwise tiebreaks such as `direct_encounter` correctly resolve a
rank — previously they were ignored during clustering.

### 2. Pure evaluation service

`src/services/playoffs/playoff-requirement.ts` exports
`evaluatePlayoffRequirement(input, now)` — pure and deterministic. It consumes
resolved standings only. It MUST NOT compare raw scores, recompute Buchholz,
Buchholz Cut, Sonneborn-Berger or direct encounter, or implement any ranking
logic. The Standings Engine remains the single source of truth.

Purpose rules:

| Purpose   | Playoff required when                                          |
| --------- | -------------------------------------------------------------- |
| champion  | rank 1 is not uniquely determined                                |
| qualifier | the qualification cutoff group straddles the cut                 |
| placement | any configured placement position is unresolved                  |
| custom    | extension point; today it falls back to the champion rule        |

Output: `required`, `reason`, `qualifiedPlayers`, `qualified`,
`unresolved_ranks`, `configuration`, `configurationValid`, `status`,
`evaluated_at`. When the tournament is not completed, `evaluated` is `false`,
`status` is `NOT_EVALUATED` and nothing is decided.

### 2b. Playoff Configuration Validation (Phase 14.3.1)

Capacity is a property of the configured **provider**, never a constant inside
the evaluation. `playoff-providers.ts` is the capability registry
(`minPlayers`, `maxPlayers`, `supportsAutomaticDraft`); `playoff-configuration.ts`
validates the qualified field against it and returns a reason plus a
recommended action. The evaluation status is one of `NOT_EVALUATED`,
`NO_PLAYOFF_REQUIRED`, `READY`, `CONFIGURATION_REVIEW_REQUIRED`.

A required playoff the configured format cannot host is an incomplete
configuration the organizer resolves — not a technical error.

### 3. Orchestration and automatic draft creation

`playoff-requirement.repo.ts` loads the tournament status, the resolved
standings and any existing playoff, runs the evaluation, and — only when a
playoff is required **and the configuration is valid** and none exists —
creates a **draft** playoff with the qualified players locked as seeds. An
invalid configuration returns `CONFIGURATION_REVIEW_REQUIRED` and creates
nothing. It is idempotent and never modifies an
existing playoff. `startDraftPlayoff` moves `draft → running`.

Server functions: `evaluatePlayoffRequirementFn`, `startPlayoff`.

### 4. Completion semantics

The database enum uses `finished`; several engine APIs said `completed`.
`src/services/tournament/status.ts` centralises `isTournamentCompleted`
(`completed | finished | archived`), fixing Final Results never publishing for a
finished tournament.

## Consequences

- Organizers never decide whether a playoff is needed; they only review and start one.
- Final Results publish immediately when no playoff is required.
- A field the configured format cannot host opens the Configuration Review
  workflow; Final Results stay unpublished (`configuration_review`) and the
  public page shows "Playoff Configuration Under Review".
- Future playoff formats extend the provider registry only — evaluation,
  orchestration and UI need no change.

## Alternatives considered

- Persisting the evaluation in a new table — rejected, it is derivable and would
  need a migration plus invalidation rules.
- Evaluating inside the Standings Engine — rejected, it would mix regulations
  policy into ranking computation.
