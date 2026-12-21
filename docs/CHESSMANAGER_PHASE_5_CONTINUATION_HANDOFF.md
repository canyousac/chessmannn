# ChessManager.in — Phase 5 Continuation Handoff

Current status:
- Phase 1 — COMPLETE
- Phase 2 — COMPLETE
- Phase 3 — COMPLETE
- Phase 4 — COMPLETE
- Phase 5 — IMPLEMENTED, NOT COMPLETE
- Phase 6 — NOT STARTED

Phase 5 current blocker:
The separate test player belongs to a different ChessManager academy/workspace. The existing tournament read authorization only allows academy members, global admins, or public tournaments, so the player cannot see the organizer's private online tournament.

Exact existing checks:
- `tournaments_select_auth`
- `can_read_tournament(...)`

Approved solution:
1. Add a tournament participant access/link table with:
   - tournament_id
   - profile_id
   - how_access_was_granted
   - timestamps
   - unique(tournament_id, profile_id)
2. Add `is_tournament_participant(...)`.
3. Widen ONLY tournament read authorization to include explicit tournament participants.
4. Keep organizer/management/staff permissions unchanged.
5. Participant access is only to that specific tournament and the user's own lobby/participation.
6. Browser cannot create arbitrary access rows; trusted server-side registration/invitation/approved-participant flow must create them.
7. Reuse the existing auth profile and existing Lichess identity relationship.
8. Keep participant access separate from `online_tournament_participants` (the latter stores Lichess tournament participation state).

Existing test tournament:
- Summer Open championship
- ChessManager ID: `3cfa3daf-3e17-40b8-9e17-04182a448eeb`

Old Lichess Arena:
- `8u3UBR4d`
- detached because it expired
- do not create another Lichess tournament for this access-model fix

Phase 5 already implemented before this discovery:
- online tournament lobby
- readiness card
- Lichess provider boundary
- Arena/Swiss join/withdraw
- idempotent join
- format-aware OAuth participation permissions
- no gameplay/board/streaming/polling

Known successful checks before the access-model fix:
- 32/32 new Phase 5 tests
- 127/127 Lichess/online tests
- TypeScript clean
- lint clean
- production build successful
- 14 pre-existing full-suite failures

Current required work:
Implement ONLY the participant-access model described above, then run the security/regression verification and update:
- `CHESSMANAGER_PHASE_5_ONLINE_TOURNAMENT_LOBBY.md`
- `CHESSMANAGER_ONLINE_TOURNAMENT_MASTER_PLAN.md`

Required security tests:
- participant A can read their permitted tournament
- participant A cannot read another private tournament
- participant A cannot manage the tournament
- participant A cannot read unrelated academy-private data
- participant B cannot access participant A's lobby state
- knowing a tournament ID alone does not grant access
- public behavior unchanged
- organizer behavior unchanged
- staff/orbiter behavior unchanged
- offline tournaments unchanged

Do NOT:
- create another Lichess tournament
- start Phase 6
- implement gameplay
- implement Board API
- implement streaming
- implement result/standings synchronization
- repeat completed Phase 1–4 work

New Lovable account:
Read this handoff plus:
- `CHESSMANAGER_ONLINE_TOURNAMENT_MASTER_PLAN.md`
- `CHESSMANAGER_PHASE_1_LICHESS_ACCOUNT_CONNECTION.md`
- `CHESSMANAGER_PHASE_2_ONLINE_TOURNAMENT_DATA_MODEL.md`
- `CHESSMANAGER_PHASE_3_LICHESS_TOURNAMENT_PROVISIONING.md`
- `CHESSMANAGER_PHASE_4_SWISS_TEAM_AND_PLAYER_ENROLLMENT.md`
- `CHESSMANAGER_PHASE_5_ONLINE_TOURNAMENT_LOBBY.md`

Inspect the repository first. Do not create duplicate models if an equivalent relationship already exists.
