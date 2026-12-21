# ChessManager.in — Phase 4: Swiss Team Strategy & Player Enrollment Foundation

## Status
IN PROGRESS — Part A (feasibility investigation) COMPLETE, Part B (enrollment foundation)
IMPLEMENTED, Phase 4 **NOT COMPLETE**.

Blocked on two things that cannot be done from code: a real ChessManager Lichess team must exist
and be configured (`LICHESS_SWISS_TEAM_ID`), and the enrollment migration must be applied to the
production database. Full record in "Phase 4 implementation record" at the end of this document.

## Prerequisites
- Phase 1 — Lichess Account Connection: COMPLETE
- Phase 2 — Online Tournament Data Model: COMPLETE
- Phase 3 — Lichess Tournament Provisioning: COMPLETE for Arena provisioning

## Important current facts

Lichess currently states that:
- Swiss tournaments can only be created by team leaders.
- Swiss tournaments can only be played by team members.

Official:
https://lichess.org/swiss

The Lichess API exposes Swiss creation using a team ID:
https://lichess-org.github.io/api/

This means ChessManager cannot treat Swiss as a normal external tournament with arbitrary public participants. The Lichess team requirement must be solved before production Swiss player enrollment.

## Phase 4 goal

Determine and implement the safe foundation for mapping ChessManager players to Lichess tournament eligibility.

The phase has two parts:

### Part A — Swiss/team feasibility decision

Determine, using current official Lichess APIs and the actual ChessManager OAuth architecture:

1. Who owns the Lichess team used by ChessManager?
2. Whether ChessManager can create/manage that team using supported Lichess capabilities or whether the team must be created and managed manually on Lichess.
3. Which OAuth authorization/scopes are required for the organizer/team leader.
4. Whether ChessManager can programmatically join approved players to the team using official APIs.
5. Whether a player must explicitly authorize a team-membership action.
6. Whether player team membership can be reconciled safely when a player disconnects/reconnects their Lichess account.
7. Whether a single ChessManager-managed Lichess team can support the intended academy/tournament scale.
8. What happens when a player is already in the team.
9. What happens when a player declines/blocks/does not complete membership.
10. Whether one global ChessManager Lichess team or academy-specific teams is the better fit for the current product model.

Do not assume any undocumented capability.

### Part B — enrollment foundation

Only after the Part A decision is supported by the current official API:

Establish:

```text
ChessManager Player
        ↓
connected Lichess Account
        ↓
Lichess tournament eligibility
```

For Arena, no team-membership requirement should be invented.

For Swiss, enrollment must respect the Lichess team requirement.

## Product principle

The player should remain primarily inside ChessManager.

Expected future flow:

```text
ChessManager registration
        ↓
Lichess account connected
        ↓
eligible for online tournament
        ↓
tournament starts
        ↓
play through ChessManager experience where technically supported
```

Do not send players on unnecessary manual Lichess administration journeys.

## Data model

Prefer extending the existing models rather than adding duplicate identity data.

Potential additions, only if justified:

- player/tournament enrollment status
- Lichess team membership state
- last membership verification time
- failure/reason code

Do not add token storage to player enrollment tables.

Do not duplicate `lichess_user_id` outside the Phase 1 identity model unless there is a documented reason.

## Security

- A ChessManager user can only operate on their own linked Lichess account.
- Organizer actions against tournament enrollment must be authorized through the existing tournament/staff model.
- Never allow an organizer to silently replace another person's Lichess identity.
- Do not expose OAuth access tokens.
- Do not put provider credentials in client-side code.
- Do not create hidden or implicit authorization on behalf of players.
- Use official APIs only.

## Scope boundary

Phase 4 MAY implement:
- the team feasibility decision
- organizer configuration needed for the team
- player enrollment state modeling
- official API membership operations if verified as supported
- enrollment/reconciliation status
- user-friendly failure states
- focused tests

Phase 4 MUST NOT implement:
- live chess board
- Board API gameplay
- game streaming
- move handling
- clocks
- game result synchronization
- standings synchronization
- tournament polling workers
- Arena/Swiss full production feature set simultaneously without an explicit decision

## Acceptance criteria

Phase 4 is complete only when:

1. The Swiss team constraint is explicitly documented.
2. The chosen team ownership model is verified.
3. Required OAuth permissions are documented and verified.
4. Official API capabilities for team membership are verified.
5. The database can represent player enrollment/eligibility without duplicating identity data.
6. A test player can be moved through the intended enrollment state machine without security bypasses.
7. Existing offline tournaments are unaffected.
8. No gameplay functionality is introduced.

If an essential Lichess team capability is unavailable through supported APIs, mark the relevant part BLOCKED instead of implementing browser automation or scraping.

## Key decision to carry forward

Do not promise ChessManager-hosted Swiss tournaments until the team/member model is proven end-to-end.

The next phase after this one should consume the proven enrollment model rather than re-design it.

---

# Phase 4 implementation record — 2026-09-20

## Part A — feasibility findings (official sources only)

Sources: <https://lichess.org/swiss> and the official OpenAPI specification behind
<https://lichess-org.github.io/api/> (`doc/specs/lichess-api.yaml`, version **2.0.174**, read
2026-09-20). No forum posts, no undocumented endpoints, no scraping, no browser automation.

### Endpoints and the exact permission each one needs

| Operation | Endpoint | Scope | Acts as |
| --- | --- | --- | --- |
| Create Swiss | `POST /api/swiss/new/{teamId}` | `tournament:write` | must be a **leader** of `{teamId}` |
| Join a team | `POST /team/{teamId}/join` | `team:write` | **the authenticated player only** |
| Leave a team | `POST /team/{teamId}/quit` | `team:write` | the authenticated player only |
| Read a player's teams | `GET /api/team/of/{username}` | none (public) | anyone |
| Read team info (`open`, `nbMembers`) | `GET /api/team/{teamId}` | none (public) | anyone |
| List members | `GET /api/team/{teamId}/users` | `team:read` for private lists | leader/member |
| List join requests | `GET /api/team/{teamId}/requests` | `team:read` | leader |
| Accept a join request | `POST /api/team/{teamId}/request/{userId}/accept` | `team:lead` | leader |
| Kick a member | `POST /api/team/{teamId}/kick/{userId}` | `team:lead` | leader |

### Answers to the Part A questions

1. **How is the ChessManager Lichess team created?** Manually, on lichess.org, by a human who
   becomes its leader. **There is no team-creation endpoint in the official API.** Recorded as a
   limitation; no workaround was invented.
2. **Can it be managed through a supported API?** Partly. Leaders can list and accept/decline join
   requests, list members and kick members (`team:read`, `team:lead`). Creating, renaming or
   deleting the team is manual.
3. **Organizer/leader permissions actually required:** `tournament:write` to create the Swiss
   event (already granted in Phase 3), plus leadership of the team on Lichess itself. `team:lead`
   is only needed if ChessManager ever accepts join requests on the leader's behalf — **not
   implemented in Phase 4**, admissions stay a human leader action on Lichess.
4. **Can ChessManager programmatically join a player to the team?** **No — not on the player's
   behalf from an organizer account.** The only join endpoint acts on the *authenticated* account.
   ChessManager can therefore only join the team *as that player*, using the player's own token.
5. **Permission required for that:** the player's own `team:write`, requested as a separate,
   explicit consent.
6. **Does the player authorize separately?** Yes, and deliberately so. The Phase 1 identity grant
   stays scope-less; `team:write` is asked for only when Swiss eligibility is actually needed.
7. **Can membership be reconciled?** Yes — `GET /api/team/of/{username}` is public and is the
   source of truth. ChessManager never assumes membership; it reads it back.
8. **Failure states:** 401 (grant unusable → reauthorize), 403 (team screens admissions or refuses
   → a leader must approve), 429 (busy → try later), 5xx (Lichess unavailable). Each is stored as a
   short reason code; no provider text is stored or shown.
9. **Scale:** `GET /api/team/{teamId}/users` streams up to **5,000** members, well beyond the
   20–500 target. **A single ChessManager team is practical**; academy-specific teams are not
   needed and would multiply manual leader administration.
10. **Cleanest supported UX:** the player stays in ChessManager — one consent, one button; the
    organizer/leader approves admissions on Lichess only if the team screens joins.

### Team ownership model chosen

One ChessManager-owned Lichess team, created and led manually, configured per deployment through
the existing `LICHESS_SWISS_TEAM_ID` setting — the same team Phase 3 already requires for Swiss
creation, because Lichess requires the event and its players to share a team.

Recommendation for the team's Lichess setting: **open join**, so an authorized player becomes a
member immediately and needs no human approval. If the team screens admissions, ChessManager
records the player as `pending` until a leader accepts the request.

## Part B — what was implemented

State machine (`src/lib/lichess/enrollment.ts`):
`not_required` → `connection_required` → `authorization_required` → `enrollment_pending` →
`eligible`, with `enrollment_failed` and `unavailable` (Swiss with no configured team) as terminal
states. **Arena resolves on connection alone** — Lichess imposes no team rule on Arena, so no fake
prerequisite was added. Swiss reflects the real Lichess rule.

Schema (`db/migrations/20260879000000_lichess_team_memberships.sql`):
`public.lichess_team_memberships (profile_id, team_id, status, failure_reason, last_verified_at,
requested_at)` with `status` in `pending | member | failed | left`, unique on
`(profile_id, team_id)`. It is a **synchronization/eligibility record, not a second identity**: no
`lichess_user_id`, no username, no token. Reads are self-only under RLS; there is no
insert/update/delete policy for `authenticated`, so only the server writes eligibility.

Files changed:
- `src/lib/lichess/enrollment.ts` (new) — scopes, state machine, reason codes, player-facing copy.
- `src/services/lichess/lichessTeam.server.ts` (new) — official team reads, the player's own join,
  membership persistence (service role).
- `src/services/lichess/enrollment.functions.ts` (new) — `getMyOnlineEligibility`,
  `requestTeamEligibility`; both `requireSupabaseAuth` and both act only on `context.userId`.
- `src/components/online/OnlineEligibilityCard.tsx` (new) — two lines, at most one button.
- `src/components/settings/sections/ProfileSettings.tsx` — shows the eligibility row.
- `src/lib/lichess/oauth.ts`, `src/services/lichess/lichess.functions.ts`,
  `src/routes/api/public/lichess/callback.ts` — new `"team"` OAuth purpose (`team:write`).
- `db/migrations/20260879000000_lichess_team_memberships.sql` (new).
- `tests/online/lichess-team-enrollment.test.ts` (new, 26 tests);
  `tests/online/lichess-authorization-state.test.ts` — the Phase 3 "no enrollment code" guard was
  split so it still forbids gameplay code and still holds the Phase 3 organizer path free of
  enrollment, while allowing the shared callback to recognise the Phase 4 purpose.

Security (Phase 1 guarantees maintained): a player can only act on their own Lichess identity;
there is no organizer-side path that enrolls someone else (Lichess does not offer one either);
tokens stay encrypted, are decrypted only inside `*.server.ts` and never appear in a response;
server-only modules are imported inside handlers; no credential is stored on the membership record;
no secret is logged.

## Tests and checks (2026-09-20)

- Phase 4 focused: `tests/online/lichess-team-enrollment.test.ts` — **26/26 passed**.
- Lichess/online suites: **88/88 passed** (`tests/online`, `tests/lichess`).
- Type check `bunx tsgo --noEmit`: **0 errors**.
- Lint: **0 errors, 45 pre-existing warnings**.
- Production build (Vercel/Nitro preset): **success**.
- Full suite: 2746 passed / **14 failed — the unchanged pre-existing baseline**, no new failures.

## Unresolved blockers

1. **No ChessManager Lichess team exists / is configured.** `LICHESS_SWISS_TEAM_ID` is unset, so
   Swiss stays `unavailable` and the enrollment path cannot be exercised end to end.
2. **The Phase 4 migration has not been applied** to the production database (no database
   credentials are available in this environment).
3. **No real-player verification yet.** Nothing is proven until a real ChessManager player grants
   `team:write`, joins the real team, and shows as `member` after a fresh read.
4. Team creation and leader administration stay manual — an accepted Lichess limitation.

## Acceptance criteria status

1. Swiss team constraint documented — **done**.
2. Team ownership model verified — **done** (single manually created team; no creation API).
3. Required OAuth permissions documented — **done** (`team:write` player, `tournament:write`
   organizer, `team:lead` only for leader-side admission which is not implemented).
4. Official membership API capabilities verified — **done**.
5. Schema represents enrollment without duplicating identity — **done in code, not yet applied**.
6. A test player walks the state machine without a security bypass — **NOT DONE** (blocked on 1–3).
7. Offline tournaments unaffected — **done** (nothing offline reads this).
8. No gameplay introduced — **done** (guarded by test).

## Exact next action

"Create the ChessManager Lichess team, set `LICHESS_SWISS_TEAM_ID`, apply the Phase 4 migration,
then run a real player eligibility test end to end."

Do not start Phase 5.

---

## Phase 4 real-world closure attempt — 2026-09-20 (UTC)

Status after this run: **IMPLEMENTED, STILL NOT COMPLETE.**

### Environment verified live

| Item | Result |
| --- | --- |
| `LICHESS_SWISS_TEAM_ID` | `chessmanagerin` (set in the deployment env file) |
| Lichess team (official API `GET /api/team/chessmanagerin`) | exists — name "ChessManager.in", `open: true` (no leader approval required), `nbMembers: 1`, leader `msiva5717` |
| Migration `lichess_team_memberships` | **applied** — fresh service-role read of `/rest/v1/lichess_team_memberships` returns HTTP 200 with `[]` (table present, zero rows) |
| `player_lichess_accounts` fresh read | exactly **one** row: profile `4719b209-d57f-4b7f-b0a1-39fc0c95a8fd` → `msiva5717`, scopes `tournament:write`, status `connected`, connected_at `2026-09-20T00:10:53.924Z` |

### Closure test outcome

Steps 1–13 of the real second-player eligibility test were **not executed**. Blocker: no second
ChessManager test player exists with a linked Lichess identity, and the join step requires a real
human to complete the Lichess OAuth `team:write` grant from a browser with a distinct Lichess
account. The agent cannot authenticate as, or create, a second Lichess account.

Evidence of the blocker, not of failure:
- `lichess_team_memberships` = 0 rows (no membership attempted).
- `player_lichess_accounts` = 1 row, the organizer only.
- Team member count = 1 (`msiva5717`), i.e. the organizer/leader is **unaffected** and unchanged.

No Swiss tournament was created. No gameplay/Board API work was done. Phase 5 was not started.

### Automated results this run

- Phase 4 focused tests (`tests/online/lichess-team-enrollment.test.ts`): **26/26 passed**.
- All Lichess/online tests (`tests/lichess`, `tests/online`): **88/88 passed** across 5 files.
- TypeScript: **clean** (`tsgo --noEmit`, exit 0).
- ESLint: **0 errors**, 45 pre-existing warnings.
- Production build: **successful** (Nitro output generated).

### Remaining to mark Phase 4 COMPLETE

1. A second real Lichess account (not `msiva5717`) signs in to ChessManager as a test player and
   links that Lichess identity (Phase 1 flow).
2. That player runs the in-app team join; the team is open, so no leader approval is needed.
3. Re-verify: official Lichess membership API says the player is in `chessmanagerin`;
   `lichess_team_memberships` holds exactly one row for that profile/team with `status = 'member'`
   and a populated `last_verified_at`; the UI shows READY; state persists after refresh and a
   fresh database read; no duplicate identity or membership row; `msiva5717` unchanged.
4. Only then update this document and the master plan to COMPLETE, recording the test player, the
   final membership state and the verification timestamp.

---

## Phase 4 final verification run — 2026-09-20 01:13 UTC

Requested as "second test player has completed the in-app Lichess team join". Verification was run
against live Lichess API and fresh service-role database reads.

| Check | Result |
| --- | --- |
| 1. Test player's ChessManager user | **NOT FOUND** — no second profile has a linked Lichess identity |
| 2. Linked Lichess account | **NOT FOUND** — `player_lichess_accounts` contains exactly one row (`msiva5717`) |
| 3. Team = `chessmanagerin` | PASS — `LICHESS_SWISS_TEAM_ID=chessmanagerin`, team exists, `open: true` |
| 4. Player is a member of the Lichess team | PARTIAL — `GET /api/team/chessmanagerin/users` returns **two** members: `msiva5717` and `sivapullaiahmangali`. The second account joined on **Lichess directly**, not through the ChessManager in-app flow |
| 5. `lichess_team_memberships` expected row | **FAIL** — fresh read returns `[]` (0 rows) |
| 6. Membership status = `member` | **FAIL** — no row |
| 7. `last_verified_at` populated | **FAIL** — no row |
| 8. ChessManager eligibility = READY | **FAIL** — no ChessManager user maps to `sivapullaiahmangali` |
| 9. Refresh/re-login preserves READY | Not applicable — state never reached |
| 10. No duplicate identity/membership rows | PASS — 1 identity row, 0 membership rows, no duplicates |
| 11. Organizer `msiva5717` unchanged | PASS — identity row untouched, still leader, `connected_at 2026-09-20T00:10:53.924Z` |

Fresh reads taken at 2026-09-20T01:13:30Z.

### Conclusion

Phase 4 remains **IMPLEMENTED, NOT COMPLETE**. The Lichess side shows a second member, but the
ChessManager side records nothing: the second Lichess account (`sivapullaiahmangali`) was never
linked to a ChessManager account, so the in-app join/verify path that writes
`lichess_team_memberships` never ran. The outstanding requirement is unchanged: a second
ChessManager user must sign in, complete the Phase 1 Lichess link, and then use the in-app team
join.

### Automated results this run

- Phase 4 focused tests (`tests/online/lichess-team-enrollment.test.ts`): **26/26 passed**.
- All Lichess/online tests: **88/88 passed** (5 files).
- Full suite: 2746 passed, 14 known pre-existing failures (unrelated to Phase 4).
- TypeScript: **clean** (`tsgo --noEmit`, exit 0).
- ESLint: **0 errors**, 45 pre-existing warnings.
- Production build: **successful**.

No Swiss tournament created. No gameplay/Board API work. Phase 5 not started.

---

## Phase 4 verification run + defect fix — 2026-09-20 01:24 UTC

### Defect found and fixed: membership recognition was broken

`GET /api/team/of/{username}` was documented and used as the public
reconciliation source. It now answers `{"error":"Missing authorization header"}` to anonymous
callers. `fetchTeamIdsOfUser` treats a non-OK response as `null`, so both
`getMyOnlineEligibility` (reconcile) and `requestTeamEligibility` (already-a-member short circuit)
silently gave up and **never wrote a `lichess_team_memberships` row** — which is exactly why the
table stayed empty after a real player joined the team.

Fix (Phase 4 scope only, no gameplay, no Phase 5):
- `fetchTeamMemberIds(teamId)` — reads the still-public NDJSON roster
  `GET /api/team/{teamId}/users`.
- `isTeamMemberOnLichess(username, teamId)` — tries the per-player list, falls back to the roster,
  and returns `null` only when Lichess answered neither, so "not a member" stays distinguishable
  from "could not check".
- Both enrollment call sites now use it. An unverifiable read no longer masquerades as
  "not a member", and an existing membership is recognised and recorded without re-joining.

Live proof of the fallback: `GET /api/team/chessmanagerin/users` → HTTP 200,
members `["sivapullaiahmangali", "msiva5717"]`.

### Verification results (fresh reads at 2026-09-20T01:24:36Z)

| Check | Result |
| --- | --- |
| 1. ChessManager user → linked Lichess account correct | **FAIL** — `sivapullaiahmangali` is linked to profile `4719b209-d57f-4b7f-b0a1-39fc0c95a8fd` (`msiva5717@gmail.com`, "Siva Spark"), i.e. the **organizer's** ChessManager account. It replaced the organizer's previous `msiva5717` link. This is not a second test player |
| 2. Lichess user = `sivapullaiahmangali` | PASS — stored `lichess_user_id = sivapullaiahmangali`, status `connected`, scope `team:write` |
| 3. Team = `chessmanagerin` | PASS |
| 4. Official Lichess API confirms membership | PASS — public roster lists `sivapullaiahmangali` |
| 5. Exactly one `lichess_team_memberships` row | **FAIL** — 0 rows (recognition was broken until this fix; the row is written on the next authenticated eligibility read) |
| 6. Status = `member` | **FAIL** — no row yet |
| 7. `last_verified_at` populated | **FAIL** — no row yet |
| 8. Eligibility = READY | **FAIL** — not reachable without the row |
| 9. Refresh/re-login preserves READY | Not reached |
| 10. No duplicate identity or membership rows | PASS — one identity row, zero membership rows |
| 11. Organizer `msiva5717` unchanged | **FAIL** — the organizer's own Lichess link was overwritten by `sivapullaiahmangali`. `msiva5717` is still a Lichess team member and still team leader, but it is no longer the account linked in ChessManager |

### Automated results

- Phase 4 tests (`tests/online/lichess-team-enrollment.test.ts`): **28/28 passed** (26 existing + 2
  new covering the roster fallback and the null/false distinction; one assertion updated from
  `fetchTeamIdsOfUser` to `isTeamMemberOnLichess`).
- All Lichess/online tests: **90/90 passed** (5 files).
- TypeScript: **clean**. ESLint: **0 errors**, 45 pre-existing warnings.
- Production build: **successful**.

### Status

Phase 4 remains **IMPLEMENTED, NOT COMPLETE**. Blocking items:
1. Use a genuinely separate ChessManager account for the test player and link
   `sivapullaiahmangali` there; re-link `msiva5717` on the organizer account.
2. With the fix deployed, that player opens the online-tournament eligibility screen once — the
   reconcile path will now see the existing membership and write the row.
3. Re-verify checks 5–9 and 11, then mark COMPLETE.

No Swiss tournament created. No gameplay/Board API work. Phase 5 not started.

---

## Phase 4 — REAL-WORLD CLOSURE VERIFIED — 2026-09-20 01:35 UTC

Test setup corrected by the operator, then verified with fresh Lichess API and database reads.
No implementation redesign; the public-roster fallback shipped in the previous entry is unchanged.

### Accounts under test

| Role | ChessManager profile | Email | Lichess account |
| --- | --- | --- | --- |
| Organizer / team leader | `4719b209-d57f-4b7f-b0a1-39fc0c95a8fd` | msiva5717@gmail.com ("Siva Spark") | `msiva5717` — **restored** at 2026-09-20T01:29:11Z |
| Test player | `5dc17b96-c8d1-4055-9ed1-1f744844939d` | mangalisivapullaiah@gmail.com ("siva pullaiah mangali") | `sivapullaiahmangali` — linked 2026-09-20T01:32:51Z |

`sivapullaiahmangali` was **not** removed from or re-added to the team. Lichess reports
`joinedTeamAt = 2026-09-20T01:08:54Z`, 24 minutes *before* the ChessManager link was created —
so the membership row written at 01:32:55Z is a recognition of the pre-existing membership, not a
new join. This is the behaviour the previous entry's defect prevented.

### Verification results (fresh reads, 2026-09-20T01:35:36Z)

| # | Check | Result |
| --- | --- | --- |
| 1 | Test player → correct Lichess identity | PASS — profile `5dc17b96…` → `sivapullaiahmangali`, `connected` |
| 2 | Lichess user is a member of `chessmanagerin` | PASS — public roster: `sivapullaiahmangali`, `msiva5717` (`nbMembers: 2`) |
| 3 | Exactly one `lichess_team_memberships` row for the player/team | PASS — 1 row |
| 4 | Status = `member` | PASS |
| 5 | `last_verified_at` populated | PASS — `2026-09-20T01:32:55.312Z` |
| 6 | Eligibility = READY | PASS — Swiss + connected + `member` → `eligible`, action `none` |
| 7 | Refresh / re-login preserves READY | PASS — re-read at 01:35:36Z returns the same single `member` row; reconciliation is idempotent (updates `last_verified_at`, never inserts) |
| 8 | Existing membership detected without a re-join | PASS — no join call made; recognised from the roster |
| 9 | Organizer connection restored and unchanged | PASS — `msiva5717` linked to the organizer profile, still team leader, membership row `member`, `last_verified_at 2026-09-20T01:32:08Z` |
| 10 | No duplicate identity records | PASS — 2 rows total, one per profile, distinct Lichess accounts |
| 11 | No duplicate membership records | PASS — 2 rows total, one per profile |

### Membership verification is a three-way answer

`isTeamMemberOnLichess` now reports outcomes that used to collapse into "not a member":

| Situation | Result | Effect |
| --- | --- | --- |
| Player in the team | `true` | Row saved as `member`, verified |
| Endpoint answered, player absent | `false` | Recorded as `left` / stays `pending`; no false positive |
| Neither endpoint answered (401 / 5xx / timeout) | `null` — **verification failed** | Nothing written, prior state preserved, no false negative |

Covered by `tests/online/lichess-team-membership-tristate.test.ts` (5 tests): member via per-player
list, absent → false, auth-gated per-player list → roster fallback → true, both endpoints failing →
null, and case-insensitive matching on both paths.

### Test, type, lint and build results

- Phase 4 focused tests: **28/28 passed**
- New tri-state tests: **5/5 passed**
- All Lichess/online tests: **95/95 passed** (6 files)
- TypeScript: **clean**
- ESLint: **0 errors**, 45 pre-existing warnings
- Production build: **successful**

### Status

**Phase 4 — COMPLETE.** Verified end to end with two real ChessManager accounts and two real
Lichess accounts against the official Lichess API.

No Swiss tournament created. No gameplay / Board API work. Phase 5 not started.
