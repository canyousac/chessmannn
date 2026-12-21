# ChessManager.in — Online Tournament Master Plan (Current Handoff)

## Purpose

Source of truth for building ChessManager.in online tournaments using Lichess as the underlying chess infrastructure.

This document is designed so a new Lovable account can continue without relying on chat history.

## Product principle

ChessManager.in remains the academy, player, registration, branding, organizer, tournament-history, notification and presentation layer.

Lichess remains the chess infrastructure for:
- online tournament execution
- pairing
- games
- legal move validation
- clocks
- game state
- resignation/draw/timeout
- game results
- official tournament standings

Do not recreate chess-server functionality inside ChessManager.

## Existing ChessManager context

Current platform includes:
- academies
- players
- offline tournaments
- tournament creation/management
- registrations
- rounds
- pairings
- results
- standings
- notifications
- tournament history
- payments
- WhatsApp campaigns
- check-in and related organizer workflows

Current product navigation is intentionally minimal:
- `/tournaments` is the primary tournament area
- Events are grouping/context, not a separate primary tournament area

Current stack:
- TanStack Start
- React 19
- Vite 7
- Tailwind CSS v4
- Supabase
- Vercel

Preserve existing performance conventions:
- React Query caching
- skeleton loading states
- friendly retryable errors
- mutation loading states
- avoid unnecessary repeated database reads

## Core online architecture

```text
ChessManager.in
    |
    | OAuth / official API
    v
Lichess
    |
    +-- tournament execution
    +-- pairing
    +-- games
    +-- legal moves
    +-- clock
    +-- game state
    +-- results
    +-- official standings
```

Live gameplay must not use per-browser polling. Use Lichess-supported streaming/API mechanisms.

## Completed phases

### Phase 1 — Lichess Account Connection
Status: COMPLETE

Verified:
- real Lichess OAuth connection
- encrypted token storage
- secure single-use callback state
- self-only ownership/security
- disconnect/reconnect implementation
- TypeScript/lint/build
- Lichess-focused tests

Database migration was applied and real account linkage was verified.

### Phase 2 — Online Tournament Data Model
Status: COMPLETE

Verified:
- tournament type supports offline/online
- `online_tournament_integrations` exists
- existing offline tournaments remain intact
- one real online ChessManager tournament persisted
- 13/13 Phase 2 tests
- TypeScript/lint/build clean
- 14 known pre-existing full-suite failures remain documented

Production test tournament:
- Name: Summer Open championship
- ChessManager ID: `3cfa3daf-3e17-40b8-9e17-04182a448eeb`
- Type: online
- Status at test: draft

### Phase 3 — Lichess Tournament Provisioning
Status: COMPLETE

Verified in production:
- real browser OAuth authorization
- real Lichess Arena tournament creation
- exact external tournament ID persisted
- exactly one integration mapping
- fresh database read returned the same mapping
- reopening the tournament did not create a duplicate
- 61 Lichess-related tests
- TypeScript clean
- lint clean with 45 pre-existing warnings
- production build successful
- 14 known pre-existing full-suite failures

Production external tournament:
- Lichess ID: `8u3UBR4d`
- Type: Arena
- Organizer account used in test: `msiva5717`
- URL: `https://lichess.org/tournament/8u3UBR4d`

Important: this proved Arena provisioning only. It did not prove Swiss provisioning or gameplay.

## Phase 4 — Swiss Team Strategy & Player Enrollment Foundation
Status: IMPLEMENTED BUT NOT COMPLETE

Official Lichess constraint:
- Swiss tournaments can only be created by team leaders.
- Swiss tournaments can only be played by team members.

Source:
https://lichess.org/swiss

Current Phase 4 implementation:
- eligibility state machine
- membership/eligibility record reusing Phase 1 Lichess identity
- server-only membership join/verification path
- small eligibility row in player settings
- Arena remains without an invented team requirement
- 26 new Phase 4 tests
- 88 combined Lichess/online tests pass
- TypeScript clean
- lint clean with 45 pre-existing warnings
- production build successful
- full suite remains at 14 known failures

Phase 4 is NOT COMPLETE because the real environment setup and end-to-end test have not been completed.

### Phase 4 remaining closure tasks

1. Create/configure the ChessManager Lichess team.
2. Apply the Phase 4 database migration.
3. Configure the production team identifier/environment value using the exact variable name from the implementation.
4. Verify the organizer/team-leader authorization path.
5. Connect a real test player Lichess account.
6. Complete the real player team-membership/eligibility flow.
7. Fresh-read the resulting database membership/eligibility state.
8. Update the master plan and Phase 4 document with the real verification evidence.
9. Only then mark Phase 4 COMPLETE.

Do not mark Phase 4 complete based only on unit tests or code inspection.

## Phase 5 — Online Tournament Lobby
Status: NOT STARTED

Do not start until Phase 4 is closed.

## Phase 6 — Two-player live-game proof of concept
Status: IMPLEMENTED — AWAITING THE LIVE TWO-PLAYER VERIFICATION / CRITICAL GATE
Decision gate still OPEN. Details: `CHESSMANAGER_PHASE_6_LIVE_GAME_POC.md`.

Must prove:
- two real players
- real Lichess-backed game
- live state updates
- clocks
- move submission
- resignation
- draw
- timeout
- browser refresh/reconnect

Critical:
Validate the exact time control and tournament context against the current Lichess Board API before committing to the production game UX.

The Phase 3 test used 3+2 Blitz for Arena provisioning. Do not assume that this time control is suitable for the ChessManager-hosted Board API.

## Phase 7 — ChessManager Game UI
Status: NOT STARTED

Native ChessManager presentation using Lichess as game authority.

## Phase 8 — Results & Standings Synchronization
Status: NOT STARTED

Centralize synchronization; avoid per-browser polling.

## Phase 9 — Full Online Tournament Workflow
Status: NOT STARTED

Complete player and organizer lifecycle only after the earlier proofs are complete.

## Phase 10 — Recovery & Operational Hardening
Status: NOT STARTED

Cover refresh, reconnect, duplicate tabs, revoked OAuth, API failures, rate limits, no-shows, stale games, termination and partial synchronization.

## Phase 11 — Scale Testing
Status: NOT STARTED

Progressive testing:
2 → 10 → 20 → 50 → 100 → 250 → 500 players.

Measure:
- API volume
- concurrent streams
- Supabase reads/writes
- Supabase Realtime
- Vercel execution
- Lichess rate limits
- browser performance
- synchronization latency

## Phase 12 — Production Rollout
Status: NOT STARTED

Internal test → small pilot → larger pilot → production.

Keep online features isolated so offline tournaments remain stable.

## Handoff protocol

Every phase must document:
1. objective
2. exact scope implemented
3. files changed
4. migrations created/applied
5. environment variables changed
6. API endpoints
7. UI changes
8. tests and results
9. known limitations
10. known bugs
11. deferred work
12. next-phase instructions
13. rollback notes where relevant
14. deployment status
15. date/status

New Lovable accounts must read the master plan and the current phase document before making changes.

## Current state

Current phase: Phase 4 — Swiss Team Strategy & Player Enrollment Foundation

Phase 1: COMPLETE
Phase 2: COMPLETE
Phase 3: COMPLETE
Phase 4: IMPLEMENTED, NOT COMPLETE
Phase 5+: NOT STARTED

Next action:
Finish the Phase 4 real-world environment setup and player eligibility test. Do not start Phase 5.
