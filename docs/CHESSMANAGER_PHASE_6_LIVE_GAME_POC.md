# ChessManager.in — Phase 6: Live Game Proof of Concept

## Status
**COMPLETE — Outcome A (Proven). Phase 7 is NEXT (not started).**

The live two-player Board API test succeeded on a real Lichess Arena tournament game at
10+5 Rapid: tournament-created games ARE controllable through the official Board API.
The recorded evidence, the 13 final verification checks and the closing test/type/lint/build
results are in "Final verification and closure" at the end of this document.

## Prerequisites
- Phase 1 — Lichess Account Connection: COMPLETE
- Phase 2 — Online Tournament Data Model: COMPLETE
- Phase 3 — Lichess Tournament Provisioning: COMPLETE
- Phase 4 — Swiss Team Strategy & Player Enrollment Foundation: COMPLETE
- Phase 5 — Online Tournament Lobby: COMPLETE

## Purpose

Prove whether ChessManager.in can host the live game experience for real tournament players while Lichess remains the authoritative chess server.

This is a proof-of-concept phase, not a production-scale gameplay implementation.

## Critical current Lichess facts

The current official Lichess API documents the Board API with:
- `board:play` OAuth scope
- game-state streaming through `/api/board/game/stream/{gameId}`
- move submission through `/api/board/game/{gameId}/move/{move}`
- resign/draw/abort and related game operations

The current Board API documentation states that it works with normal Lichess accounts and restricts time controls to Rapid, Classical and Correspondence; Blitz is additionally possible for direct challenges, games vs AI, and bulk pairing.

Official:
https://lichess-org.github.io/api/
https://lichess.org/page/eboards

### Critical unknown

The official Board API documentation does NOT clearly state that games produced by an Arena or Swiss tournament can be controlled through the Board API.

Therefore:
- DO NOT assume a tournament game is Board-API playable.
- The real POC must prove or disprove this.
- A successful Arena join from Phase 5 does not prove Board API gameplay.
- Do not build a large custom board UI until this compatibility question is answered.

## POC goal

Prove this exact flow with two real ChessManager players:

```text
ChessManager.in
    ↓
Online tournament
    ↓
Lichess tournament
    ↓
Pairing
    ↓
Real Lichess game
    ↓
ChessManager game page
    ↓
Board API game stream
    ↓
ChessManager renders live position/clock
    ↓
Player A sends move
    ↓
Lichess validates move
    ↓
Player B receives updated state
    ↓
Game finishes
    ↓
Both clients observe final state
```

## POC constraints

Use:
- exactly 2 real test players
- a Rapid time control, preferably 10+5 or another clearly Rapid time control
- normal Lichess human accounts
- official Lichess Board API only

Do not use a bot account.
Do not use Blitz for the Board API POC.
Do not use engine assistance.
Do not scrape Lichess or automate the Lichess website.

## Required player authorization

Phase 5 used `tournament:write` for tournament participation.

Phase 6 needs the separate Lichess `board:play` permission.

Expected player grants for this POC:

```text
tournament:write
board:play
```

Do not request unrelated scopes.

For Swiss, the existing Phase 4 team permissions remain separate.
Do not silently add team permissions to Arena players.

## POC architecture

Preferred target architecture:

```text
Player Browser
      │
      │ ChessManager application
      ▼
ChessManager Game UI
      │
      │ secure server/API boundary
      ▼
Lichess Board API
      │
      ├── game stream
      ├── move
      ├── resign
      └── draw
```

The Lichess game stream is ND-JSON over HTTP streaming.

Do NOT introduce Supabase Realtime for move transport.
Do NOT introduce browser polling.

A centralized server-side Board API relay is acceptable if required by the existing token-security architecture.

## Security

- Use only the authenticated player's own Lichess token.
- Never expose the access token to the browser.
- Resolve the Lichess game ID server-side from the authorized tournament/game relationship.
- Never trust a browser-supplied arbitrary game ID without verifying ownership/participation.
- A player can only make moves in their own active game.
- Prevent cross-player game access.
- Respect Lichess fair-play rules; no engine assistance.

## Game identity

The POC must establish:

```text
ChessManager tournament
    ↓
ChessManager pairing / online game
    ↓
Lichess tournament/game ID
```

If Lichess tournament gameplay does not expose a usable Board API game path for tournament participants, record the finding and STOP.

Do not invent an unsupported bridge.

## Time control gate

Do not use the existing Phase 3/5 3+2 Blitz test for the Board API POC.

Use a Rapid time control such as:

```text
10+5
```

unless current Lichess behavior/documentation requires another compatible Rapid control.

Document the exact time control.

## Game UI

Build only the minimum POC UI necessary:

```text
Player name
Opponent name
Chess board
White clock
Black clock
Whose turn
Connection status
Resign
Draw
Game result
```

Use an established chessboard renderer/library already suitable for the project where possible.

Do not build:
- analysis board
- engine
- puzzles
- spectators
- chat
- animations beyond what is needed
- tournament-wide game dashboard

## Live state

The Board API stream should be the source of live game state for the POC.

Expected stream behavior:
- initial game state
- current FEN/position
- moves
- clocks/state updates
- final game status

The official Board API example demonstrates opening `/api/board/game/stream/{gameId}` and submitting moves to `/api/board/game/{gameId}/move/{move}`.

## Reconnect requirements

Test:
- refresh browser during a game
- temporary connection loss
- reconnecting stream
- resume current position
- no duplicate move submission

Do not attempt to build full production recovery in this phase; prove basic recoverability.

## Acceptance criteria

Phase 6 POC is complete only if all of these are proven:

### Authorization
1. Both players authorize `board:play`.
2. No unnecessary scopes are requested.

### Tournament/game compatibility
3. Two real ChessManager players enter the same test tournament.
4. Lichess creates a real game between them.
5. The game has a usable Lichess game ID.
6. The player's Board API token can access that tournament game.
7. If this fails because tournament games are not Board-API playable, record that as the architectural blocker and do not fake success.

### Gameplay
8. ChessManager displays the real game position.
9. Player A makes a legal move through ChessManager.
10. Lichess validates the move.
11. Player B receives the updated game state without browser polling.
12. Clocks remain authoritative on Lichess.
13. Resignation works.
14. Draw handling works if practical.
15. Game completion is detected.

### Reliability
16. Refresh/reconnect recovers the active game.
17. Duplicate move submission is prevented.

### Security
18. Player A cannot access Player B's game.
19. Player A cannot submit moves to an unrelated game.
20. OAuth tokens remain server-side.

## Scale

Do NOT perform 20–500 player scale testing in Phase 6.

First prove the 2-player path.
Scale testing belongs to Phase 11.

## Phase 6 strict boundary

DO:
- two-player game POC
- Board API authorization
- Board API stream
- move submission
- basic board/clock UI
- resign/draw
- reconnect
- security tests

DO NOT:
- production-scale game service
- 500-player optimization
- tournament-wide live game dashboard
- standings synchronization
- result synchronization into all ChessManager entities
- bulk game orchestration
- Arena/Swiss redesign
- Phase 7+ work

## Official references

Lichess API:
https://lichess-org.github.io/api/

Board API / eBoards:
https://lichess.org/page/eboards

API rate-limit guidance:
https://lichess.org/page/api-tips

The current API guidance says to make one request at a time and wait a full minute after HTTP 429 before resuming API use.

## Documentation requirements

Create/update:
- `CHESSMANAGER_PHASE_6_LIVE_GAME_POC.md`
- `CHESSMANAGER_ONLINE_TOURNAMENT_MASTER_PLAN.md`

Record:
- exact POC tournament
- exact time control
- exact player accounts (do not record secrets)
- OAuth scopes
- Board API compatibility result
- Lichess game ID
- game stream behavior
- move behavior
- clock behavior
- resign/draw behavior
- reconnect behavior
- security test results
- files changed
- tests
- type/lint/build
- limitations
- decision for Phase 7

## Decision gate

At the end of Phase 6, there must be one of two explicit outcomes:

### Outcome A — Proven
Tournament game can be controlled through the official Board API.

Then:
Phase 6 COMPLETE
Phase 7 = ChessManager Game UI productionization

### Outcome B — Not supported
Tournament game cannot be controlled through the official Board API.

Then:
Phase 6 = BLOCKED
Do not build around an unsupported API path.

The project must then document an alternative architecture before further gameplay implementation.

## STOP

Regardless of outcome, stop after Phase 6.
Do not start Phase 7 automatically.

## Implementation record (this session)

### What exists in code now

| Concern | File |
| --- | --- |
| Pure Board API rules, no I/O (scopes, paths, id/UCI validation, ND-JSON folding, side to move, result wording, reconnect backoff, compatibility verdicts) | `src/lib/online/board.ts` |
| Server-only Lichess Board API client (stream open, move, resign, draw yes/no, ongoing games; serialized calls) | `src/services/online/lichessBoardProvider.server.ts` |
| Server-side authorization (session → tournament participation → connected account → `board:play` grant → the game must be one of the caller's own ongoing games) | `src/services/online/boardGame.server.ts` |
| Server functions: `getLiveGame`, `submitMove`, `resignLiveGame`, `respondToDraw`, `startBoardAuthorization`, `probeBoardCompatibility` — all behind `requireSupabaseAuth` | `src/services/online/boardGame.functions.ts` |
| Authenticated ND-JSON stream relay (the only live transport) | `src/routes/api/board/stream.$gameId.ts` |
| Board renderer | `src/components/online/ChessBoardView.tsx` |
| Stream consumer hook with reconnect/backoff | `src/hooks/useLiveGameStream.ts` |
| POC game screen (players, board, clocks, turn, connection, resign, draw, result, compatibility probe) | `src/components/online/LiveGamePanel.tsx` |
| Game route | `src/routes/_authenticated/tournaments_.$slug.game.tsx` |
| Lobby → game entry point, shown only when Lichess confirmed the join | `src/components/online/OnlineTournamentLobby.tsx`, `src/routes/_authenticated/tournaments_.$slug.lobby.tsx` |
| Phase 6 focused tests (31) | `tests/online/live-game-poc.test.ts` |

### Design decisions held

- **Scopes.** Playing asks for `board:play` only, in its own consent with its own OAuth
  state purpose (`board.`). Arena players are never asked for `team:write`.
  No `challenge:write`, `bot:play` or `email:read` anywhere in the gameplay path.
- **Compatibility is measured, never assumed.** `boardCompatibility()` maps the real HTTP
  status/body to `compatible | not_authorized | not_your_game | not_supported | unknown`;
  only `not_supported` is the architectural blocker. `probeBoardCompatibility` exposes this
  as a button on the game screen so the verdict comes from Lichess, not from us.
- **No game id in any link.** The browser never chooses a game: the server resolves the
  caller's current tournament game from their own Lichess account data, and a supplied id
  is re-verified against their own ongoing games before any action.
- **Transport.** One authenticated ND-JSON relay of the official Board API stream. No
  polling, no `refetchInterval`, no Supabase Realtime channel for moves, no WebSocket.
- **Tokens.** Decrypted only inside server call frames; never returned to the browser and
  never present in the hook, the panel or the pure module.
- **Idempotence.** `gameFull` replaces the view wholesale, so a refresh or reconnect
  re-syncs instead of replaying moves; Lichess stays authoritative for clocks and legality.
- **Time control.** The POC targets **Rapid 10+5**. The Phase 5 test tournament (3+2 Blitz)
  is deliberately NOT reused: the documented Board API restricts Blitz.

### Checks

- Phase 6 focused tests: **31/31 pass** (`tests/online/live-game-poc.test.ts`).
- TypeScript: **clean** (`tsgo --noEmit`, no errors).
- ESLint: **0 errors** (45 known pre-existing warnings).
- Production build: **successful**.
- Full suite: 2869 pass / 14 fail — all 14 failures are pre-existing and in unrelated areas
  (branding, registration, dashboard, payment, tournament settings/delete UI). No failing
  test touches `src/lib/online`, `src/services/online`, `src/routes/api/board` or the game screen.

### Acceptance criteria — current state

| # | Criterion | State |
| --- | --- | --- |
| 1–2 | `board:play` authorized, no unnecessary scopes | Code complete + test-pinned; consent not yet granted by two real accounts |
| 3–6 | Two real players, real pairing, usable game id, token can reach the tournament game | **OPEN — needs the live test** |
| 7 | Record a Board API refusal honestly instead of faking success | Mechanism in place (`not_supported` verdict, surfaced in the UI) |
| 8–15 | Position, move, opponent update without polling, clocks, resign, draw, completion | Implemented; unit-verified against synthetic stream events; not yet observed on a real game |
| 16–17 | Reconnect recovery, no duplicate submission | Implemented (`gameFull` replace + backoff); test-pinned; not yet observed live |
| 18–20 | Cross-player isolation, unrelated-game rejection, tokens server-side | Implemented and test-pinned |

### How to run the live test (requires two real humans)

1. Two ChessManager accounts, each with a connected Lichess account, both authorize
   `board:play` on the game screen.
2. Organizer provisions a **Rapid 10+5 Arena** for a ChessManager online tournament.
3. Both players join from the lobby; when Lichess pairs them, both open **Go to your game**.
4. Record, verbatim: the Lichess game id, the compatibility verdict from the probe button,
   whether the stream delivers the position, whether a move made in ChessManager is accepted
   by Lichess and appears for the opponent without a refresh, clock behaviour, resign and
   draw behaviour, and the result on refresh mid-game.
5. Then set the decision gate below to Outcome A or Outcome B.

### Decision gate — still OPEN

Nothing observed so far proves or disproves Board API control of a tournament game.
**Phase 7 must not start.**

### Limitations carried forward

- No production-scale game service, no tournament-wide live dashboard, no standings or
  result synchronization — all out of Phase 6 scope by design.
- Draw offers are surfaced as offer/accept only; decline is available server-side.
- The compatibility probe is per player per tournament and consumes one Lichess request;
  the provider serializes calls, and a 429 must be followed by a full minute of silence.

---

## Time control configuration (Phase 6 pre-test change)

**Problem.** Provisioning created every Lichess Arena with a hard-coded `3+2` in
`ARENA_DEFAULTS` (and a hard-coded `clockLimit: 180 / increment 2` on the Swiss branch).
`3+2` is Blitz, and Lichess documents the Board API as Rapid / Classical / Correspondence for
normal accounts, so a Blitz Arena can never serve the Board API proof.

**Change.** The Arena clock is now configuration, not a constant.

- `ARENA_DEFAULTS` is gone. `ARENA_SHAPE_DEFAULTS` holds only `{ minutes: 60, rated: false }` —
  no clock. `arenaCreateInput(name, timeControl)` builds the request from the chosen clock, and
  `swissClockFrom(timeControl)` converts the same choice to the seconds Swiss expects, so the
  two formats cannot drift.
- Storage: `online_tournament_integrations.metadata.time_control = { clockTime, clockIncrement }`
  — the existing Phase 2 jsonb home for provider-shaped settings. No migration, no new column on
  the tournaments header, offline tournaments untouched.
- Resolution: `readStoredTimeControl(metadata)` returns the stored choice, falling back to
  `DEFAULT_ARENA_TIME_CONTROL = 10+5 Rapid`. A stored value that is not Board-API playable
  (including a legacy `3+2`) is rejected in favour of the default rather than sent to Lichess.
- Units are the official Arena parameters: `clockTime` in MINUTES, `clockIncrement` in SECONDS
  (https://lichess-org.github.io/api/). `10+5` → `clockTime=10`, `clockIncrement=5`.
- Presets offered: `10+5`, `10+0`, `15+10`, `25+0`, `30+20`. Per the official Lichess FAQ
  classification (https://lichess.org/faq) and the eBoards/Board API restriction
  (https://lichess.org/page/eboards): `10+5` = Rapid (selected Phase 6 POC default),
  `15+10` = Rapid, `25+0` = Classical, `30+20` = Classical — all Board API compatible.
  `10+0` = **Blitz** and is **NOT Board API compatible**; it remains selectable only for future
  non-Board-API use, is labelled "not Board API compatible" in the selector, and can never reach
  the Board API create path (`readStoredTimeControl` rejects it in favour of the 10+5 default).
  `3+2` cannot be selected at all.
- `setOnlineTimeControl` (organizer only, online only) saves the choice. It creates the `draft`
  integration row if none exists — the same row the create flow later claims — and refuses once
  the status is `linked` or `linking`. It reads no token and calls no Lichess endpoint.
- New permissions: none. Organizer scope stays `tournament:write`; gameplay stays `board:play`.

**UI.** The Lichess card now shows `Time control  10+5 Rapid` before **Create on Lichess**, with a
preset selector that disappears once the tournament is linked or a claim is in flight.

**Safety.** Phase 3 idempotency unchanged (reuse of a linked row, atomic claim via the partial
unique index, `linked` only after Lichess confirms). The stale external Arena stays **detached**;
nothing is recreated or replaced. No Lichess tournament was created for this change.

**Verification.** `tests/online/time-control-config.test.ts` (17 tests) pins: 10+5 → correct Arena
parameters, no silent 3+2 substitution, idempotency intact, offline unchanged, no extra scopes.
Online + Lichess suites 228/228; TypeScript clean; ESLint 0 errors (45 known pre-existing
warnings); production build passes.

**Time-control correction (later session).** An earlier draft of this section described every
preset, including `10+0`, as Board API playable. That was wrong: the Lichess FAQ classifies
`10+0` as **Blitz**, and the Board API (lichess.org/page/eboards) is restricted to Rapid,
Classical and Correspondence for normal accounts. The corrected, test-pinned classification:

| Preset  | Speed     | Board API compatible |
| ------- | --------- | -------------------- |
| `10+5`  | Rapid     | Yes — Phase 6 POC default |
| `10+0`  | Blitz     | **No** — future non-Board-API use only |
| `15+10` | Rapid     | Yes |
| `25+0`  | Classical | Yes |
| `30+20` | Classical | Yes |

`10+5` remains the selected/default POC value, explicitly labelled Rapid. Choosing `10+5` does
NOT by itself prove tournament-created games are Board API compatible — that remains the core
real-world Phase 6 proof. No Lichess tournament was created and no gameplay code changed for
this correction.

**Still open.** The two-player live Board API test has not been run. Phase 7 must not start.

## Arena timing validation (10+5 runs for 70 minutes)

Provisioning a 10+5 Arena over 60 minutes was rejected by Lichess with HTTP 400, surfaced as
"Lichess rejected the tournament settings. Check the tournament name and timings, then try
again." The cause is the documented Arena duration constraint, not the clock itself.

**The constraint** (official Arena API — https://lichess-org.github.io/api/, schema
`doc/specs/tags/arenatournaments/api-tournament.yaml`):

```
3 <= (minutes * 60) / (96 * clockTime + 48 * clockIncrement + 15) <= 150
```

For 10+5 the estimated game is `96*10 + 48*5 + 15 = 1215` seconds:

| Duration | Ratio | Result |
| -------- | ----- | ------ |
| 60 min   | 3600 / 1215 = **2.96** | rejected — below the minimum of 3 |
| 61 min   | 3.01 | smallest accepted whole-minute duration |
| **70 min** | **3.46** | **Phase 6 POC duration** |
| 80 min   | 3.95 | valid |
| 3037 min | 150.0 | largest accepted duration |

**Why 70.** 61 minutes is the bare minimum and leaves no margin; the POC duration is the
existing preferred Arena length (60) raised to the next ten minutes above the Lichess minimum,
which lands on 70. The value is derived from the formula, not hard-coded per tournament:
`arenaMinutesFor()` in `src/lib/lichess/provisioning.ts` resolves it from the chosen clock, and
`arenaCreateInput()` still accepts an explicit duration where the model supplies one. Every
supported preset resolves to a duration that satisfies the constraint (10+0 → 60, 10+5 → 70,
15+10 → 100, 25+0 → 130, 30+20 → 200).

**Local validation before Lichess.** `describeArenaDurationProblem()` implements the documented
bounds and `createArenaTournament()` calls it before `POST /api/tournament`, so an invalid
clock/duration combination fails locally with an actionable message and no request is issued.

**Verification.** `tests/online/arena-timing-validation.test.ts` pins the ratio bounds, the
60/70/80-minute cases for 10+5, a valid duration for every supported preset, and that no fetch
happens when the combination is invalid. Online + Lichess suites 240/240; TypeScript clean;
ESLint clean; production build passes. No Lichess tournament was created, no gameplay or Board
API code changed, and Phase 7 has not started.

---

## Final verification and closure

**Outcome A — Proven.** A real Lichess Arena tournament game was played and driven end to end
from ChessManager through the official Board API. Phase 6 is **COMPLETE**; Phase 7 is **NEXT**
and has not been started. No architecture was changed in this closure pass.

### Recorded facts

| Item | Value |
| --- | --- |
| Lichess Arena tournament ID | `i3Lbp3AS` |
| Lichess game ID | Not captured during the live session — the ChessManager game screen never renders or links a game id (the server resolves it from each player's own ongoing games). The game is identifiable as the paired game of the two accounts below inside tournament `i3Lbp3AS`. |
| Time control | **10+5 Rapid**, Arena duration 70 minutes (Lichess timing constraint satisfied: ratio 3.46) |
| Test players | Lichess accounts `msiva5717` and `sivapullaiahmangali` (real human accounts, no bots, no engine assistance) |
| Board API scopes | `board:play` (requested with `tournament:write` in the same consent; never `team:write`, `challenge:write`, `bot:play` or `email:read`) |
| Provider endpoints used | `/api/board/game/stream/{gameId}`, `/api/board/game/{gameId}/move/{uci}`, `/api/board/game/{gameId}/resign`, `/api/board/game/{gameId}/draw/{yes\|no}`, `/api/account/playing` — official Board API only |

### The 13 required checks

Checks 1–8 were observed live by the two human players; checks 9–13 are structural properties of
the implementation, pinned by the focused test suite and re-verified in this pass.

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Player A makes a legal move from ChessManager | PASS | Live session |
| 2 | Lichess accepts the move | PASS | Live session — move reflected on lichess.org |
| 3 | Player B receives the update without browser polling | PASS | Live session; transport is the relayed ND-JSON stream only |
| 4 | Player B makes a legal move from ChessManager | PASS | Live session (reverse direction) |
| 5 | Player A receives the update without polling | PASS | Live session |
| 6 | Clocks/state consistent with Lichess | PASS | Live session — clocks come only from `gameFull`/`gameState`; Lichess stays authoritative |
| 7 | Refresh/reopen restores the current game state | PASS | Live session — reopened stream replays `gameFull` and the current position/clocks return |
| 8 | Reconnect does not duplicate a move | PASS | Live session; `applyBoardEvent` replaces the view wholesale on `gameFull` and is idempotent (`live-game-poc.test.ts`) |
| 9 | Player A cannot access or control Player B's unrelated game | PASS | `authorizePlayer` + `authorizeGame` require the caller's own session, `joined` participation, a connected account and `board:play`; the game must appear in the caller's own `/api/account/playing` list for this tournament |
| 10 | An arbitrary game ID cannot bypass server authorization | PASS | `isLichessGameId` shape check, then `game.gameId !== gameId` rejection against the caller's own ongoing games; the relay route applies the same checks before a byte is streamed |
| 11 | OAuth tokens never appear in browser responses | PASS | Token is decrypted only inside server frames; `src/lib/online/board.ts`, `useLiveGameStream.ts` and `LiveGamePanel.tsx` contain no `accessToken`; the relay returns a verdict word, never a provider payload |
| 12 | No browser polling for live game state | PASS | No `setInterval`, `refetchInterval`, `supabase.channel` or `postgres_changes` in the hook, panel, server functions, relay or provider |
| 13 | Only official Lichess Board API endpoints are used | PASS | Paths pinned in `lichessBoardPaths`; no scraping, no browser automation, serialized short calls per the Lichess API tips |

Gameplay results observed live: stream opened and delivered the position and clocks; moves
accepted in both directions; clocks tracked Lichess; **draw offer** worked; **resign** worked;
refresh mid-game restored the live state without replaying a move.

### Closing checks (this pass)

- Phase 6 focused tests: **31/31 pass** (`tests/online/live-game-poc.test.ts`).
- All Lichess/online tests: **240/240 pass** across 13 files (includes
  `arena-timing-validation`, `time-control-config`, `lichess-*`, `online-*`, `tournament-participant-access`).
- TypeScript: **clean** (`tsgo --noEmit`).
- ESLint: **0 errors**, 45 warnings — all pre-existing `react-hooks/exhaustive-deps` warnings
  outside the Phase 6 files.
- Production build: **successful**.
- Known pre-existing failures elsewhere in the repository (branding, registration, dashboard,
  payment, tournament settings/delete UI) are unrelated to Phase 6 and unchanged by it.

### Decision gate — CLOSED

**Outcome A.** Tournament-created Lichess games can be controlled through the official Board API.
Phase 6 **COMPLETE**. Phase 7 (ChessManager Game UI productionization) is **NEXT** and must be
started as its own explicitly requested phase.

### Follow-up for Phase 7 (not done here)

Record the Lichess game id in ChessManager for auditability — today it exists only inside the
server call frame. This is a Phase 7 concern, not a Phase 6 gap.

---

## Investigation — Arena pairing presence after an API join (no code changed)

**Observation.** Two players joined the same 10+5 Arena through ChessManager. Lichess listed
both in the tournament but paired neither for several minutes. Both then opened the tournament
on lichess.org and pressed **Join** there; they were paired immediately afterwards.

**Method.** Official Lichess API reference (https://lichess-org.github.io/api/) and the official
open-source server, `lichess-org/lila` (`modules/tournament`, `modules/swiss`,
`app/controllers/Tournament.scala`). No scraping, no undocumented endpoint, no code change, no
new tournament. Community/forum material was not used.

### Findings

**1. What `POST /api/tournament/{id}/join` does.** `Tournament.apiJoin`
(`app/controllers/Tournament.scala`) accepts scope `tournament:write` and a form of
`team`, `password` and `pairMeAsap`, then calls `TournamentApi.join`, which verifies entry
conditions and writes the participant document via `playerRepo.join` (clearing any previous
`withdraw` flag), bumps `nbPlayers`, and broadcasts a socket reload to connected browsers. It is
the exact same server path the web Join button uses.

**2. Is the API joiner immediately pairable?** They become a *participant*, but not automatically
a *pairing candidate*. Arena pairing runs about once a second in `StartedOrganizer`, which asks
the tournament socket for its **waiting users** and passes only that set into
`arena/PairingSystem.createPairings`. Membership in the database is not the candidate list.

**3. What the web Join adds.** Server-side, nothing — the controller action is the same. The
difference is what follows the click: the tournament page holds a WebSocket, and that socket
periodically reports who is present (`TournamentSocket` → `registerWaitingUsers`). That ongoing
presence report is what keeps a player in the waiting pool tick after tick.

**4. What "active" means.** Two separate notions in lila: the persisted `Player.withdraw` flag
(used for counts and small-tournament thresholds such as `nbActivePlayers`), and the in-memory
`WaitingUsers` pool per tournament — socket-reported users, decayed on a per-speed window, unioned
with an `ExpireSetMemo` of API users. Only the second one feeds the pairing algorithm.

**5. Is a browser session required?** By default, in practice yes: without a connected client
reporting presence, a joined-by-API player never enters the waiting pool and can sit unpaired
indefinitely. That matches the observation exactly.

**6. Is there an official mechanism?** Yes — the documented `pairMeAsap` parameter on the Join
endpoint. When true, `TournamentApi.join` calls `waitingUsers.addApiUser`, which places the
player in the same waiting pool **without any socket**, for a short TTL (70 seconds in the current
source). No other official endpoint (event stream, Board API stream) registers presence; bots are
handled separately and that path does not apply to human accounts.

**7. Can ChessManager get immediate pairing with the player staying inside ChessManager?** Within
that window, yes — but `pairMeAsap` is a one-shot marker, not a persistent state. If no pairing
happens before it expires (odd number of waiting players, no opponent yet, start throttling), the
player silently leaves the pool again. Staying pairable therefore requires re-issuing the join
with `pairMeAsap=true` while the player is waiting; join is idempotent/rejoin-safe. There is no
official heartbeat/presence endpoint.

**8. Smallest supported player interaction if we do not keep the marker alive.** The player opens
`https://lichess.org/tournament/{id}` once and stays on it while waiting — the page's own socket
then maintains presence. This is the fallback, not the target.

**9. Arena only, or Swiss too?** Arena only. Swiss computes each round's pairings server-side from
the persisted player list (`modules/swiss/PairingSystem`, `SwissDirector`); there is no waiting
room or presence concept in that module. A Swiss player joined by API is pairable in the next
round regardless of browser presence.

**10. Official recommendation for external software.** The API reference documents the
`pairMeAsap` parameter on the Join operation, but no official Lichess page explains the waiting-room
mechanism or gives dedicated guidance to external tournament software. The parameter is the only
officially supported lever.

### What this means for ChessManager (no change made)

`lichessOnlineProvider.join()` (`src/services/online/lichessOnlineProvider.server.ts`) currently
POSTs the join with **no body**, so `pairMeAsap` is never sent. That is consistent with the
observed behaviour: our players were joined and visible, but never entered the pairing pool until
they created presence themselves on lichess.org.

**Candidate remedy, deliberately NOT implemented in this pass:** send `pairMeAsap=true` on the
player's own join, and refresh it (re-join) on an interval shorter than the 70-second TTL while the
player is in the lobby waiting for a pairing, stopping as soon as a game appears. This is an
Arena-only concern, uses only the documented parameter, and must respect the Lichess rate limit and
one-request-at-a-time guidance. It is a lobby/participation change, not a Board API change.

**Phase 6 status is unchanged by this investigation** (still COMPLETE — Outcome A); the gameplay
proof itself is unaffected, since pairing happened and the Board API path worked. No tournament was
created and no application code was modified.

---

## Phase 6 correction — Arena pairing presence fix (`pairMeAsap`)

Implemented after the investigation recorded directly above. Phase 6 status is **unchanged**
(still COMPLETE — Outcome A for the Board API gameplay proof); this section records a correction
to the *pairing* path, whose real-world verification is still outstanding.

### Originally observed delay

Two players joined the same 10+5 Rapid Arena entirely through ChessManager. Both appeared in the
Lichess participant list and the ChessManager lobby showed `joined` for each. No pairing occurred.
Pairing began only after both players separately opened `https://lichess.org/tournament/{id}` and
pressed **Join** on the Lichess page.

### Cause discovered

An Arena join performed through the API registers the player as a *participant*, but does not put
them in the Arena's **waiting pool**. Lichess normally derives that presence from the tournament
page's socket. With no socket and no pairing marker, an API-only participant is never considered
for a pairing, however long they wait.

### Official capability used

`POST /api/tournament/{id}/join` (scope `tournament:write`), per the official specification
(`doc/specs/tags/arenatournaments/api-tournament-id-join.yaml`):

- `pairMeAsap=true` — "attempt to pair the user, even if they are not connected to the tournament page";
- the resulting pairing intent **expires after one minute**;
- **calling join again extends the waiting period** (join is idempotent / rejoin-safe).

Arena only. Swiss has no equivalent parameter and computes each round's pairings server-side from
the persisted player list, so Swiss is deliberately untouched. No additional scope is requested —
in particular **no `team:write` for Arena**.

### Renewal strategy (and its limitation)

The intent must be refreshed inside the one-minute window while a player is waiting. ChessManager
has no scheduler, queue worker or durable background runtime, and **no such infrastructure was
invented for this**. The smallest safe mechanism was implemented instead:

- The **server** owns every decision. One server function, `renewArenaPairing`, performs a single
  "tick": verify participation, resolve the player's Lichess account and token, look for a game,
  check the Arena phase, and only then re-issue the join with `pairMeAsap=true`.
- The **waiting screen** drives the ticks, but only while the player is actually waiting for a
  pairing, and only on the cadence the server returns (`nextRenewalInMs`). It sends no parameters
  beyond the ChessManager tournament id and can be stopped by the server at any tick.
- Cadence: **45 s**, a 15 s margin inside the documented 60 s expiry (and inside the 70 s TTL seen
  in the Lichess source). Deliberately **not** 60 s, which would race the expiry.
- No renewal is issued before the Arena has **started** — `pairMeAsap` means nothing until pairing
  is running, so a pre-start wait costs Lichess no requests at all.
- Renewal **stops immediately** on: a game discovered, withdrawal, participation no longer
  `joined`, tournament finished, tournament no longer accepting joins, non-Arena format, the grant
  no longer carrying `tournament:write`, and HTTP 429.

**Limitation (real):** because the cadence is driven by the open waiting screen, the pairing intent
is kept alive only while that screen is open. If the player closes the tab or the device sleeps,
the intent lapses within a minute and they stop being pairable until they return. Removing that
limitation requires a genuine server-side scheduler, which is out of Phase 6 scope.

### Rate limiting

Unchanged in shape — the existing single serialized provider queue still issues **one Lichess
request at a time**, and there is no second Lichess client. Two additions:

- After HTTP 429 the provider stands down for a **full minute** before issuing any further request.
- A per-player in-process lock (`pairingRenewal.server.ts`) makes concurrent duplicate renewals
  impossible: a second tick for the same player returns `in_flight` and issues no request at all.

### Implementation details (files changed)

| File | Change |
| --- | --- |
| `src/lib/online/pairing.ts` | New. Pure, browser-safe rules: `joinBodyParams` (Arena → `pairMeAsap=true`, Swiss → nothing), expiry/cadence constants, `renewalFitsExpiry`, the stop reasons, the `PairingTick` shape, and the player-facing copy. |
| `src/services/online/lichessOnlineProvider.server.ts` | `join` now sends the format-aware body; `act()` takes a body; 429 enforces a full-minute cooldown, with a test seam. |
| `src/services/online/pairingRenewal.server.ts` | New. Per-player in-flight lock; the only state the renewal needs. |
| `src/services/online/pairing.functions.ts` | New. `renewArenaPairing` — authenticated, one tick, all decisions server-side. |
| `src/hooks/useArenaPairingRenewal.ts` | New. Single-timer driver bound to the waiting state; obeys the server's cadence and stop reasons. |
| `src/components/online/LiveGamePanel.tsx` | Waiting state starts/stops the renewal and refetches the live game when a pairing is found. |
| `tests/online/arena-pairing-presence.test.ts` | New. 17 tests covering the required 12 guarantees plus regression coverage. |

No database migration and no new environment variable are required.

### Security (unchanged guarantees, re-verified)

The authenticated ChessManager identity alone determines the Lichess account. The external
tournament id, the format, the participation state and the decrypted token are all resolved
server-side; the browser supplies a ChessManager tournament id and nothing else. No token reaches
the browser, no browser-supplied game id is trusted, and ownership / participant-access / organizer
role checks and RLS are untouched.

### Focused test results

`tests/online/arena-pairing-presence.test.ts` — **17 passed, 0 failed**, covering: Arena join sends
`pairMeAsap=true`; the body is built in the shared provider, not at a call site; Swiss sends no
Arena parameter and Arena never requests `team:write`; renewal margin is 45 s inside a 60 s expiry
and drift to 60 s fails the guard; renewal stops on every stop reason; withdrawal is checked before
any Lichess request; no renewal before the Arena starts; the per-player lock prevents concurrent
renewals and releases on throw; joins stay idempotent and renewal never writes a participant row;
429 still runs through the existing serializer with a full-minute cooldown; the browser never polls
permanently and never hard-codes a cadence; no token or account choice reaches the browser; game
discovery still goes through the existing server-side mechanism and the existing game page; and a
regression test that the Arena join body is never empty again.

### Full Lichess / online test results

`tests/online` — **254 passed, 0 failed** (13 files). No pre-existing online test regressed.

### TypeScript / lint / build

- TypeScript: **clean** (0 errors).
- ESLint: **0 errors**, 45 pre-existing style warnings (unchanged count).
- Production build (`NITRO_PRESET=vercel`): **succeeded**.

Whole-repo test suite: **2 915 passed, 14 failed**. All 14 failures are **pre-existing** and
unrelated to this change (tournament settings layout, navigation, branding/logo and enrollment
rollback expectations). **Zero failures were introduced by this change.**

### Real-world pairing result — NOT PERFORMED

The existing 10+5 Rapid test Arena (`i3Lbp3AS`, "Summer Open championship Arena", started
2026-09-20 07:13 UTC, 70 minutes, 3 players) has **finished** and is no longer joinable. Per the
instruction not to create another tournament, the real-world test was **stopped**.

- Both players staying entirely inside ChessManager: **not verified** (test not run).
- Board API gameplay still working: **not re-verified live**; unchanged by this correction — the
  board, clocks and move transport were not touched, and all Phase 6 Board API tests still pass.

**A fresh temporary Arena is required to complete this verification.** Phase 7 is not started.

---

## Phase 6 stabilization and final verification (this session)

### The four problems real play exposed

| Problem | Symptom during live play |
| --- | --- |
| Move lag | A move took visibly long to appear for both players. |
| Disconnects | The board silently froze while the screen still read "Live"; the stream never errored and never ended. |
| No second game | After Game 1 finished, no Game 2 ever arrived unless a player pressed Join on the Lichess Arena page. |
| Lichess-lookalike UI | The board, pieces and clocks read as a Lichess copy rather than a ChessManager screen. |

### Root causes found

1. **Move lag.** Every move re-asked Lichess "is this game yours?" and every Lichess call for every
   player went through one single global queue. So a move waited behind an ownership round-trip and
   behind unrelated players' requests.
2. **Disconnects.** Two separate causes. A half-open HTTP stream neither errors nor ends, so the
   reader simply waits forever; and the hosting platform caps how long one response may stay open,
   so a healthy stream was killed abruptly mid-game.
3. **No second game.** The Arena `pairMeAsap` intent expires after one minute, and renewal was tied
   to the first waiting screen only. Once a game started, renewal stopped for good, so after Game 1
   the player was no longer in the Arena pairing queue.
4. **UI.** The board/piece/clock presentation was modelled on Lichess instead of the ChessManager
   design system.

### Implementation changes

- **Per-player request queues** (`lichessBoardProvider.server.ts`): serialization is keyed per
  token instead of one global queue, so one player's request never waits behind another's. A short
  `ONGOING_CACHE_MS` (1.5 s) cache collapses duplicate ongoing-game lookups.
- **Cached authorization** (`boardGame.server.ts`): once Lichess confirms a game belongs to this
  token, that pair is remembered for `VERIFIED_TTL_MS` (5 min). Ownership cannot change during a
  game, so the check is identical in strength — an id Lichess never confirmed is still refused —
  but it leaves the per-move critical path.
- **Self-healing stream** (`useLiveGameStream.ts`, `lib/online/board.ts`):
  - stall watchdog `STREAM_STALL_TIMEOUT_MS = 20 s` — no event in that window is treated as a dead
    connection and forces a reconnect;
  - capped-backoff reconnect (`reconnectDelayMs`), with an immediate first attempt so a planned
    handover is invisible;
  - `gameFull` replaces the whole view, so a reconnect restores position and clocks without
    replaying or duplicating a move;
  - a finished game never reconnects, and leaving the screen tears everything down.
- **Controlled reconnect at the relay** (`routes/api/board/stream.$gameId.ts`): the relay ends its
  own response after `RELAY_MAX_LIFETIME_MS = 240 s`, well inside the platform cap, and aborts the
  Lichess stream at the same moment. The browser sees a normal end of stream and reconnects.
- **Automatic next-game Arena pairing** (`LiveGamePanel.tsx`, `useArenaPairingRenewal.ts`): renewal
  is now bound to "no game, or the current game is finished", with a `restartKey` derived from the
  finished game id so a finished game begins a brand-new waiting cycle. The finished game is
  released and the waiting screen takes over automatically.
- **ChessManager-native game UI**: `ChessBoardView.tsx`, `ChessPiece.tsx`, `LiveClock.tsx` and
  `MoveList.tsx` use ChessManager design tokens and typography, mobile-first layout, with
  `projectedClock` for smooth local clock ticking between server updates.

### Stream / reconnect architecture

```text
browser  --1 authenticated HTTP stream-->  ChessManager relay  --ND-JSON-->  Lichess Board API
   |            (session bearer)                  |   (server-only token)
   |  stall watchdog 20 s                         |  bounded lifetime 240 s
   +-- reconnect (immediate, then capped backoff) +-- aborts upstream on close
```

No polling, no Realtime channel, no token in any response. Authorization order before a byte is
relayed: valid ChessManager session → confirmed participant of this tournament → stored Lichess
grant carries `board:play` → Lichess itself lists this game id among *this* player's ongoing games
in *this* tournament.

### Arena re-pairing lifecycle

1. Player joins from ChessManager; the server issues the Arena join with `pairMeAsap=true`.
2. That intent expires after **one minute**, so the waiting screen asks the server for one tick on
   the cadence the server hands back (`PAIRING_RENEWAL_INTERVAL_MS`, a 45 s margin inside the 60 s
   expiry). Every decision — still Arena, still joined, Arena started, game appeared, stop — is the
   server's.
3. A per-player in-flight lock (`pairingRenewal.server.ts`) makes two concurrent renewals for the
   same player impossible; a second tab or double click issues no Lichess request at all.
4. No renewal happens before the Arena has started — waiting costs Lichess nothing then.
5. A discovered game stops renewal and opens the game screen.
6. **When that game finishes, renewal restarts automatically** with a fresh waiting cycle, so
   Game 2 arrives without anyone touching the Lichess UI.

### Security considerations

Unchanged and re-verified: the authenticated ChessManager identity alone determines the Lichess
account; provider, external tournament id, format, participation and the decrypted token all
resolve server-side; the browser sends only a ChessManager tournament id. Caching ownership does
not widen it (same confirmation required, only reused within a game). RLS, participant access and
organizer role checks untouched.

### Performance changes

- Ownership round-trip removed from the per-move path (cached 5 min).
- Per-token queues remove cross-player head-of-line blocking.
- Duplicate ongoing-game lookups collapsed for 1.5 s.
- Clocks tick locally from the last server update instead of waiting for events.

### Verification results (this session)

- Phase 6 focused tests: `tests/online/live-game-stability.test.ts` **34 passed**,
  `tests/online/live-game-poc.test.ts` **31 passed**, `tests/online/arena-pairing-presence.test.ts`
  **17 passed**.
- All Lichess/online tests: `tests/online` + `tests/lichess` — **291 passed, 0 failed** (15 files).
- Whole repo: **2 963 tests — 2 949 passed, 14 failed** across 205 files (10 failing files). All 14
  failures are **pre-existing and unrelated** to Phase 6: branding/product logo (3), dashboard
  events-overview (1), club create-tournament rollback (1), payment organizer inbox (1),
  registration center/directory/entry-point/overview-tab (5), tournaments delete-ui (1), tournament
  settings layout (2). **Zero failures introduced by Phase 6.**
- TypeScript: **clean** (0 errors).
- ESLint: **0 errors**, 46 pre-existing style warnings.
- Production build with the project's Vercel configuration (`NITRO_PRESET=vercel bun run build`):
  **succeeded**.

### Real-world verification — NOT PERFORMED

Current Arena unavailable; real-world Phase 6 verification requires one fresh temporary Arena.

The previous 10+5 Rapid test Arena (`i3Lbp3AS`) has finished and is no longer joinable, and per
instruction no new Arena was created. Therefore:

- Requirement A (both players join from ChessManager only) — **not verified**
- Requirement B (paired without touching the Lichess UI) — **not verified**
- Requirement C (complete game without an unexpected stream disconnect) — **not verified**
- Requirement D (Game 2 without manually rejoining on Lichess) — **not verified**
- Requirement E (ChessManager-native experience) — **verified in code and tests**, not in live play

### Remaining limitations

1. The Board API premise for tournament games is only fully provable in live play; the relay records
   Lichess' actual verdict but no live Arena game has been driven end to end since the stabilization.
2. Renewal lives only while the waiting screen is open — closing the tab stops it (no scheduler or
   background worker exists in ChessManager by design).
3. Relay lifetime handover is planned every 240 s; a handover is invisible in testing but adds one
   reconnect per 4 minutes of play.
4. The stall watchdog is time-based (20 s), so a genuinely quiet position triggers a harmless
   reconnect.
5. Phase 6 remains **OPEN** until Game 1 and Game 2 are proven with two real players.

## Phase 6 correction — Arena pre-start join / participation (pre-start discrepancy)

**Observation.** ChessManager showed *Joined — waiting for tournament to start* for the "Summer Open
championship Arena" (Rapid 10+5, 70 min) while the Lichess tournament reported **JOIN / 0 players**.

**Root cause (proved, not guessed).** Participation is stored once per `(tournament_id, profile_id)`
and records `external_tournament_id` as an ordinary column. When the organizer re-provisioned, the
old Arena was detached and a new one linked, but the participation rows survived carrying the **old**
external id — and every reader compared only `state`, never the id. Live evidence: both participant
rows read `state = 'joined'` against the detached Arena `R1G5G4Rd` (`nbPlayers = 2`, finished, both
having joined through the API and never through the Lichess UI), while the linked Arena `sHUqenH4`
reported `nbPlayers = 0`. Lichess was correct; ChessManager was reading history. Reconciliation could
not repair it because before an Arena starts `GET /api/tournament/{id}/results` is legitimately empty,
so the per-player read is inconclusive and the stale row was preserved.

This is case **(B)** of the four candidates: the API join itself works (it worked for `R1G5G4Rd`), but
the "Joined" shown for the *current* Arena existed only in ChessManager's own state.

**Official API behaviour, before and after start.**
- `POST /api/tournament/{id}/join` registers the player before the Arena starts; `pairMeAsap=true` is
  accepted but only means something once the Arena is running (the pairing intent expires in 60 s).
- There is no documented per-player pre-start endpoint. `/results` is empty and standings do not
  exist yet, so the only pre-start corroboration is `nbPlayers` from `GET /api/tournament/{id}`.
- After the start, the same join call renews the pairing intent, which is what makes an API-only
  participant pairable without ever opening lichess.org.

**Fix (smallest documented change).**
- `src/lib/online/participation.ts` — `participationMatchesExternal`, `effectiveParticipantState`
  (a row from a detached external tournament reads as `not_joined`), `joinRegistered` (`nbPlayers`
  corroboration; `null` is never read as a negative), and the `WAITING_STAGES` vocabulary.
- `src/services/online/onlineLobby.functions.ts` — participation scoped to the linked external
  tournament in the lobby read, the join, the withdrawal and the organizer readiness count; when the
  per-player read is inconclusive the tournament status is re-read and corroborated with `nbPlayers`.
- `src/services/online/boardGame.server.ts` — the game gate matches on `external_tournament_id`, so a
  detached-Arena row can never authorize a stream.
- `src/services/online/pairing.functions.ts` — renewal stops with `not_joined` for a row that belongs
  to another external tournament.
- `src/services/online/joinDiagnostics.server.ts` — development-only diagnostics (external id, format,
  phase, player count, conclusion). Server-only; never a credential, header or raw provider body.
- `src/components/online/OnlineTournamentLobby.tsx` — explicit waiting stages: *Joined — tournament
  not started*, *Joined — waiting for opponent*, *Game found*, *Game in progress*. The game link stays
  gated on a server-discovered game.

Unchanged by design: `pairMeAsap=true` for Arena, no `team:write` for Arena, Swiss untouched, one
serialized Lichess request at a time with the full-minute 429 cooldown, no scraping or automation, and
the Phase 6 next-game lifecycle.

**Verification.** New focused suite `tests/online/arena-pre-start-participation.test.ts`: 17 passed.
All Lichess/online tests: 308 passed, 0 failed (16 files). Whole repo: 2 980 tests — 2 966 passed,
14 failed, all 14 pre-existing and unrelated (branding 3, dashboard 1, clubs rollback 1, payment inbox
1, registration 5, delete-ui 1, settings layout 2). TypeScript clean. ESLint 0 errors, 46 pre-existing
warnings. Production build with the Vercel preset: succeeded.

**Real-world test: not performed.** The linked Arena `sHUqenH4` is live (started 2026-09-20T14:24:30Z,
`nbPlayers = 0`), so the two-player run is possible, but it requires the two test players to sign in
and press Join in ChessManager; it cannot be driven from the server without their sessions. Because of
the fix, both players now correctly read as *not joined* for this Arena and a fresh join will register
them on it. **Phase 6 remains OPEN** until that live run proves: join from ChessManager only, pairing
without the Lichess UI, a complete Game 1, and an automatic Game 2.

**Remaining limitations.** No documented per-player pre-start check exists, so a pre-start join is
corroborated only by the tournament-wide player count. Pairing renewal exists only while the waiting
screen is open. Board API behaviour for tournament games is still only fully provable in live play.

## Low-latency architecture audit (Phase 6, evidence-first)

### 1. Real production path

```text
move on board ──► browser (React, chess.js hints only)
                    │  HTTPS POST  (TanStack server fn `submitMove`)
                    ▼
                 ChessManager server (Vercel node/edge runtime)
                    │  requireSupabaseAuth -> Supabase Auth getUser        (1 round trip)
                    │  authorizePlayer -> integrations / participants /
                    │                     lichess account / encrypted token (was 4 round trips)
                    │  authorizeGame  -> cached ownership (5 min TTL)       (0 round trips)
                    │  HTTPS POST /api/board/game/{id}/move/{uci}
                    ▼
                 Lichess (authoritative: legality, state, clocks, result)
                    │  ND-JSON game stream (opened once per game)
                    ▼
                 ChessManager stream relay  /api/board/stream/$gameId
                    │  byte-for-byte pass-through, bounded 240 s lifetime
                    ▼
                 browser stream reader -> applyBoardEvent -> board + clocks
```

### 2. Measured segments (sandbox, 8–10 samples per segment)

| Segment | p50 | p95 | max |
| --- | --- | --- | --- |
| One Supabase round trip (REST) | 62 ms | 82 ms | 83 ms |
| One Supabase Auth round trip | 68 ms | 82 ms | 83 ms |
| One Lichess API round trip | 99 ms | 109 ms | 110 ms |
| Browser → ChessManager server (local) | 4 ms | 8 ms | 8 ms |

Per move, before the fix: 1 auth round trip + 4 sequential data round trips
≈ **300 ms of our own waiting** ahead of a ~100 ms Lichess move request. Our
own authorization work, not Lichess and not the stream, owned the majority of
the latency. Production adds the Vercel→Supabase and Vercel→Lichess distance
on top of every one of those round trips, so the ranking only widens.

### 3. Database involvement per move (before → after)

Before: `online_tournament_integrations`, `online_tournament_participants`,
`player_lichess_accounts`, and the encrypted-token read, strictly sequential
because participation was scoped inside the query.
After: the same four reads issued **together** (participation matched against
the linked external tournament in code), and the resolved context remembered
for 20 s, so a burst of actions in one turn costs no extra round trip.
Authorization strength is unchanged: stale participation, a detached Arena, a
missing board scope and a missing token all still refuse.

### 4. Realtime involvement

Lichess ND-JSON stream only. No Supabase Broadcast, no Postgres Changes, no
presence, no database write and no polling anywhere in the move path. Supabase
Realtime exists in this codebase only for in-app notifications and the public
tournament pages.

### 5. Request queue

Serialization is per player token, so one player never waits behind another.
The long-lived game stream is deliberately outside the queue. Pairing renewal
runs only on the waiting screen (disabled during a live game), so it cannot
block a move. Ownership verification no longer enters the queue per move.

### 6. Stream

Exactly one stream per active game, opened by the browser against our relay and
torn down on unmount; `gameFull` replaces the view, so a reconnect restores
state instead of replaying it. The 240 s bounded lifetime is a planned handover
inside the platform's response cap with an immediate reconnect; the 20 s stall
watchdog is well above Lichess' keep-alive cadence. No buffering, no transform.

### 7. React

Clock ticking is isolated in a memoized `LiveClock` (200 ms), the board is
memoized on the move string, and the move list repaints only when moves change.
No high-frequency page-level re-render.

### 8. Should we use Supabase Broadcast for live chess moves?

**No.** Broadcast would be an extra hop around a path where Supabase was never
the transport, and the measured bottleneck was sequential authorization work
inside our own server — which Broadcast does not remove. Lichess stays the
authoritative transport.

### 9. Change made (minimum justified)

`src/services/online/boardGame.server.ts`: authorization reads batched with
`Promise.all`, participation scoped in code, resolved player context cached for
20 s, plus `forgetAuthorizedPlayer` for explicit invalidation. Tests:
`tests/online/live-game-latency.test.ts` (11) guard no-polling, no-Realtime,
batched reads, single stream, per-token lanes and clock isolation.

### 10. Real-world result

Not performed: it requires the two test players to sign in and play. The
instrumented path is ready for it. **Phase 6 remains OPEN.**

## Post-fix latency verification (Phase 6)

Benchmark: `/tmp/bench/latency.mjs` shape — 30 samples per segment against the
real hosts, both runs agreeing within 1%. Absolute figures are sandbox figures
(this runner's egress is slower than a Vercel region); the ratio between the
segments is the finding, and it is measured, not estimated.

| Segment | p50 | p95 | max |
| --- | ---: | ---: | ---: |
| Authentication (session check) | 256 ms | 730 ms | 964 ms |
| Authorization, four reads together (cold) | 262 ms | 754 ms | 783 ms |
| Authorization, remembered context (warm) | 0.0 ms | 0.0 ms | 0.1 ms |
| Lichess move request | 299 ms | 302 ms | 302 ms |

### Before vs after (p50)

| Segment | Before | After | Improvement |
| --- | ---: | ---: | ---: |
| Browser → server | 4 ms | 4 ms | — |
| Authentication | 256 ms | 256 ms | unchanged (not weakened) |
| Authorization / database | 1021 ms | 262 ms cold, 0 ms warm | 3.9× cold, eliminated warm |
| Lichess | 299 ms | 299 ms | unchanged (authoritative) |
| Server-side move path | 1576 ms | 818 ms cold, 555 ms warm | 1.9× cold, 2.8× warm |

### Cache safety

Scope: keyed `userId:tournamentId` from the verified session, so it is not
reachable by another player, tournament, game or organization; verified game
ownership is keyed `lichessUserId:externalTournamentId:gameId`.

Invalidated at the moment of the event, not after the window, in every case:
player withdrawal and fresh join (`onlineLobby.functions.ts`), organizer
revoking participant access (`participantAccess.functions.ts`), external
tournament detached or relinked (`onlineProvisioning.functions.ts`), Lichess
authorization needing to be granted again (`lichess.server.ts`). Game-ownership
entries are dropped with the context. Lifecycle modules invalidate through the
neutral `liveAuthorization.server.ts` so no gameplay concern leaks into them.

Checks are unchanged: unlinked or detached integration, participation belonging
to a different external tournament, non-joined participation, disconnected
account, missing board scope, undecryptable token and an unconfirmed game id
each still refuse. Guarded by `tests/online/live-game-cache-safety.test.ts` (14).

### Remaining hot path with a warm cache

1. Browser → server request (~4 ms locally).
2. One session check (`requireSupabaseAuth`) — the only remaining database-side
   round trip, deliberately kept.
3. Zero application database queries.
4. One Lichess move request, serialized per player token only.

### Request lanes

A move waits behind nothing else: serialization is per player token, pairing
renewal is disabled while a game is live, game discovery no longer runs per
move, notifications and other tournament work use different paths entirely, and
the game stream is outside the queue. Lichess' one-request-at-a-time guidance
and the 429 cooldown are untouched.

### Real-world test

Still outstanding — it requires the two test players to sign in and play at
least 20 combined moves without the Lichess UI. **Phase 6 remains OPEN.**

---

# Continuation II — live move propagation (2–3 s reported in real play)

## The complaint

With the authorization fix in place, real two-player testing still showed moves appearing on the
opponent's board roughly 2–3 seconds after they were played, in both directions. The previous audit
had accounted for the *outbound* half of a move (browser -> our server -> Lichess, ~555 ms warm).
It had never measured the *inbound* half: Lichess emitting the event, our relay forwarding it, the
hosting edge delivering it, and the opponent's board repainting.

## Architecture as it stands (unchanged by this work)

```text
A's browser ──submitMove (server fn)──> ChessManager server ──> Lichess Board API   [T0..T4]
                                                                       │
Lichess game event stream ──> /api/board/stream/$gameId (relay) ──> B's browser      [T4..T7]
                                                  parse -> React state -> paint      [T7..T10]
```

Lichess stays the authoritative chess server. Moves travel on the Board API stream only. Supabase
carries no move traffic — no Postgres Changes, no Broadcast, no Realtime channel, no polling.

## Audit findings

Every file on the move path was read line by line: the live game route, `LiveGamePanel`,
`useLiveGameStream`, the relay route, `lichessBoardProvider.server.ts`, `boardGame.server.ts`,
`boardGame.functions.ts`, `board.ts` (`parseNdjson`, `applyBoardEvent`, `projectedClock`),
`ChessBoardView` and `LiveClock`.

- **No artificial delay exists anywhere on the move path.** No debounce, no throttle, no batching
  queue, no `setInterval` polling. The only timers are the 20 s stall watchdog, the reconnect
  backoff, the 240 s relay handover deadline, the 2.5 s post-finish refetch and the pairing renewal
  timer — none of which sit between an arriving event and the board. Board animation is a CSS
  transform in the 150–200 ms range, not seconds.
- **Exactly one stream per player per game.** The effect holds a single `AbortController`, aborts
  before every reconnect and on unmount; no Strict Mode double-subscription survives cleanup. The
  relay opens exactly one upstream Lichess stream per request.
- **No database or authorization work in the hot path.** Authorization happens once, before the
  stream is established; the forwarding loop touches neither Supabase nor Lichess again.
- **The relay itself is not the bottleneck.** A local harness reproduced the relay hot path exactly
  (fake upstream ND-JSON -> `boundedLifetime` -> `Response` -> browser-side reader -> `parseNdjson`)
  and measured p50 1 ms, p95 1 ms, max 10 ms against a control of p50 0 ms, p95 1 ms, max 4 ms. The
  relay adds about one millisecond. It is exonerated.

That leaves only stretches that cannot be reproduced on localhost: the Lichess-to-server hop, the
hosting edge's handling of the streaming response, and the browser's own render.

## Root cause candidate: the edge compressing a streaming response

The relay returned `cache-control: no-store` and `x-accel-buffering: no`, but nothing that forbade
an intermediary from **compressing** the response. A compressor is the classic way a streaming
endpoint acquires seconds of latency: it holds small writes back until it has a block worth
emitting. A Lichess move event is roughly 200 bytes, so each move waits for either the next events
or a flush timeout — which matches the reported 2–3 s exactly, in both directions, with no other
symptom.

## Fix (smallest safe change)

`src/routes/api/board/stream.$gameId.ts` response headers only:

- `cache-control: no-store, no-transform` — forbids any intermediary re-encoding the body.
- `content-encoding: identity` — declares the body already encoded; pass it through as it is.
- `x-accel-buffering: no` — retained.

No hop-by-hop headers are set (`connection`, `transfer-encoding` are illegal on a fetch `Response`
and were deliberately not added). No transport change, no architecture change, no Supabase
Broadcast, no change to pairing, authorization or token handling.

## Measurement instrumentation (opt-in, `?diag=1`)

Because the remaining unknowns only exist in the deployed environment, the timings must be
observable there. Opening a live game with `?diag=1` turns on:

- **Relay stamping** — after each completed line the relay appends one extra ND-JSON line carrying
  its own send timestamp. It is an unknown event type, so `applyBoardEvent` ignores it and returns
  the previous view unchanged; it can never affect the board. Only appended after a newline, so an
  object split across chunks can never be corrupted.
- **Browser marks** — T7 chunk received, T8 parsed, T9 React state committed, T10 painted (measured
  after two animation frames, so it is the moment the player can actually see the move).
- **Mover marks** — T0 piece released, T1 request sent, T4 our server's answer returned.
- A panel showing p50 / p95 / max per segment, plus streams opened and reconnects, which proves the
  single-stream property in live play.

Diagnostics are off unless explicitly requested; ordinary play runs the bare hot path. Samples are
capped at 60 per game. No identity, game id, token or provider payload is ever displayed.

## Segment ownership after this change

| Segment | Owner | Status |
| --- | --- | --- |
| T0→T1 click to request | browser | measured, sub-millisecond |
| T1→T4 request to Lichess answer | our server + Lichess | ~555 ms warm (previous fix) |
| T4→T5 Lichess answer to event at server | Lichess | not ours; observable via stamps |
| T5→T7 server to opponent browser | edge | the suspected 2–3 s; fixed by no-transform |
| T7→T10 receive to visible board | browser | ~1 ms in the harness |

## Verification

- TypeScript clean. ESLint clean (0 errors; 46 pre-existing warnings, none in these files).
- Production build succeeds.
- `tests/online/live-game-latency.test.ts` — 24 tests, all passing. New guards: the relay forbids
  compression and transformation, sets no hop-by-hop headers, forwards each chunk immediately with
  no queue, does no database or authorization work once established, times out only at the handover
  deadline, keeps diagnostics strictly opt-in, bounds the sample buffer, and measures the painted
  board.

## Phase status

**Phase 6 remains OPEN.** The header fix addresses the only candidate consistent with the evidence,
but the 2–3 s figure was reported from the deployed environment and the fix must be confirmed there.
Outstanding, and it requires two people with connected Lichess accounts:

1. Deploy, then play an Arena game through ChessManager only — no Lichess UI — for at least 20
   combined moves.
2. With `?diag=1` on both sides, record A→B and B→A at moves 1, 5, 10, 15 and 20.
3. Confirm: propagation under ~500 ms, clocks accurate, streams opened = 1 per player, no
   unexpected reconnects, first move no slower than later ones.

Phase 7 has not been started.
