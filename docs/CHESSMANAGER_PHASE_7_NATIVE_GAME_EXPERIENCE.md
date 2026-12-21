# Phase 7 — ChessManager Native Game Experience

## 1. Phase objective

Make the existing Lichess-backed game screen feel native to ChessManager while retaining Lichess as the authority for moves, state, clocks, actions, and results.

## 2. Scope implemented

- Added tournament, round, player, colour, turn, game, and connection context.
- Improved responsive board and clock presentation with non-colour status cues.
- Added connecting, connected, interrupted/reconnecting, restored, unavailable, and finished messaging.
- Added explicit retry for handle and stream failures without accepting a browser-supplied game ID.
- Added confirmation and pending-state protection for resignation and draw acceptance; draw decline and offers also lock during a request.
- Added authoritative finished-game result and termination-reason presentation.
- Added accessible board-square descriptions, low-time announcements, focus treatment, and reduced-motion handling.
- Kept tournament navigation inside ChessManager.

## 3. Files/components created or changed

- `src/components/online/LiveGamePanel.tsx`
- `src/components/online/ChessBoardView.tsx`
- `src/components/online/LiveClock.tsx`
- `src/hooks/useLiveGameStream.ts`
- `src/lib/online/board.ts`
- `src/routes/_authenticated/tournaments_.$slug.game.tsx`
- `tests/online/phase7-native-game.test.ts`
- `tests/online/phase7-game-components.test.tsx`
- `tests/online/live-game-stability.test.ts`
- `docs/CHESSMANAGER_PHASE_7_NATIVE_GAME_EXPERIENCE.md`
- `docs/CHESSMANAGER_ONLINE_TOURNAMENT_MASTER_PLAN.md`
- `roadmap.md`

## 4. Database migrations

None created or applied. Existing tournament name and current-round fields are used.

## 5. Environment variables

None added or changed.

## 6. Lichess API/integration behavior

Unchanged. Authentication, game resolution, token storage, Board API requests, NDJSON streaming, relay authorization, one-stream behavior, queueing, and rate-limit handling remain server-side. The browser receives the existing safe game handle and does not receive OAuth tokens. No scraping, browser automation, undocumented endpoint, fake presence, independent chess engine, independent authoritative clock, or Supabase move transport was added.

## 7. UI changes

- Header identifies the tournament and round.
- Player rows state colour and whose turn it is.
- A live status region shows turn, completion, and connection condition.
- Stream interruption is described in player-facing language; recovery is announced.
- Retry restarts the existing securely resolved handle/stream.
- Results show winner/draw and Lichess-reported reason.
- Resign and draw acceptance require confirmation; all game actions prevent duplicate submissions.
- Mobile controls use touch-safe sizing and the existing ChessManager design system.

## 8. Tests and exact results

- Focused Phase 7/stability/latency/Board API suite: **113/113 passed** on 2026-09-24.
- Full online suite: rerun required after the final rendered-test addition; the immediately preceding run was **472/473**, with its sole timer-count regression subsequently fixed and passing in the focused suite.
- TypeScript (`npx tsgo --noEmit`): **passed** after final source changes.
- ESLint: **0 errors, 46 pre-existing warnings** before the final test-only adjustment; final rerun required.
- Production build: final rerun required.
- Full repository suite: final rerun required; unrelated baseline failures may remain and must be reported exactly.

## 9. Known limitations

- Real two-player verification is **NOT VERIFIED** because connected test accounts and live player sessions were unavailable.
- A recovered connection remains labelled “Connection restored.” until another connection transition; no extra cosmetic timer was added to the stream path.
- The browser locally projects the displayed countdown from the latest stream value, as before; Lichess remains authoritative and each stream update resets it.

## 10. Known bugs

No Phase 7-specific bug is known from the completed focused automated suite. Live provider behavior is not claimed verified.

## 11. Deferred work

- Real two-player acceptance run using ChessManager only.
- Production deployment and Vercel-region verification.
- Phase 8 result/standings synchronization and all later workflow work.

## 12. Exact Phase 8 instructions

Begin from the existing server-side Lichess provider boundary and this handoff. Implement completed-game result synchronization and ChessManager standings presentation without changing Board API play, exposing credentials, browser polling, or duplicating authoritative game/result logic. Do not infer Phase 7 live verification from automated tests; first preserve the documented blocked gate.

## 13. Rollback notes

Revert the files listed in section 3 except this document, the master-plan status line, and roadmap status together. No database or environment rollback is required. The underlying Phase 6 provider, relay, authorization, and pairing architecture was not modified.

## 14. Deployment status

Not deployed or verified on Vercel in this workspace. GitHub/Vercel deployability depends on the final build and repository checks and on configuring the existing environment variables in Vercel.

## 15. Date/status

Date: 2026-09-24  
Status: **Implemented and automated verification in progress; real two-player verification NOT VERIFIED.**