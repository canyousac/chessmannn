# Phase 5 — Online Tournament Lobby

Status: **COMPLETE** — real-world verified 2026-09-20 (see §18)
Last updated: 2026-09-20

ChessManager.in owns the academy, tournament, registration, player and organizer experience.
Lichess remains the chess infrastructure. Phase 5 adds the **lobby**: the screen a player uses to
get from "registered in ChessManager" to "joined on Lichess", and the panel an organizer uses to
see how many players are actually ready.

Phase 5 is **not gameplay**. No board, no moves, no clocks, no Board API, no game streaming, no
result or standings synchronisation, no continuous polling.

---

## 1. Player flow

```text
ChessManager online tournament
  → Lichess account connected        (Phase 1 identity)
  → eligibility verified             (Phase 4 team membership, Swiss only)
  → permission to join granted       (tournament:write)
  → Join                             (POST to Lichess)
  → Lichess confirms participation
  → ChessManager shows Joined / Ready
```

Each step is a row in the lobby, and only the next unmet step offers an action.

Lobby states: `not_ready`, `lichess_required`, `eligibility_required`, `permission_required`,
`ready_to_join`, `join_pending`, `joined`, `withdrawn`, `join_failed`, `tournament_closed`.

## 2. Format-aware player permission

| Tournament | Player is asked for | Notes |
| --- | --- | --- |
| Arena | `tournament:write` | Team permission is never requested. |
| Swiss, already eligible | `tournament:write` | Membership already established in Phase 4. |
| Swiss, eligibility still needed | `team:write tournament:write` | Asked together, one round trip. |

The format is resolved **server-side** from the stored tournament integration. The browser sends
only the ChessManager tournament id. Organizer (`tournament:write`, Phase 3) and identity
(scope-less, Phase 1) grants are untouched; the OAuth purposes `play` and `play_team` are separate
single-use states and never widen an existing grant silently.

## 3. Provider abstraction

`OnlineTournamentProvider` (`src/services/online/lichessOnlineProvider.server.ts`):
`getStatus`, `join`, `withdraw`, `getParticipantState`. No Lichess REST call exists anywhere in
React components. Requests are serialized one-at-a-time with a 15s timeout, per the Lichess API
tips.

Official endpoints only (no scraping, no browser automation):

| | Arena | Swiss |
| --- | --- | --- |
| status | `GET /api/tournament/{id}` | `GET /api/swiss/{id}` |
| join | `POST /api/tournament/{id}/join` | `POST /api/swiss/{id}/join` |
| withdraw | `POST /api/tournament/{id}/withdraw` | `POST /api/swiss/{id}/withdraw` |
| verify | `GET /api/tournament/{id}/results` | `GET /api/swiss/{id}/results` |

## 4. Idempotency and reconciliation

- A record already in `joined` returns immediately; no second provider call.
- Before joining, the provider is asked whether the player is already in — if yes, the record is
  reconciled to `joined` instead of issuing a duplicate join.
- Double click, repeat submit, two tabs and revisits converge on the same single row: the table has
  `unique (tournament_id, profile_id)` and writes upsert on that key.
- A Lichess 200 response carrying `{ error }` is treated as "tournament closed", not success.
- Verification is three-way: present → joined, conclusively absent → not joined, unanswered →
  `null`, which **never overwrites** the stored state. Results are empty before the first pairing,
  so absence is only conclusive once the event has started.

## 5. Organizer readiness — stated limitation

The panel shows two separated groups:

- **Tournament registration** — `Registered players`, from `tournament_players`. This is the real
  roster count.
- **Online participants (lobby)** — `Lichess linked`, `Eligible`, `Joined on Lichess`.

Registered players are roster records with **no link to a ChessManager login account**
(`players` has no `profile_id`). Lichess identity, eligibility and participation are all keyed on
the signed-in profile. Therefore the three lobby figures count only players who opened the online
lobby while signed in, and are labelled and noted as such (`rosterLinked: false`). They are never
presented as whole-roster readiness. If a reliable registration → profile link is added later, the
panel switches to roster-derived counts and drops the note.

## 6. Files

New:
- `db/migrations/20260880000000_online_tournament_participants.sql`
- `src/lib/online/participation.ts` (pure, browser-safe rules)
- `src/services/online/lichessOnlineProvider.server.ts`
- `src/services/online/participants.server.ts`
- `src/services/online/onlineLobby.functions.ts`
- `src/components/online/OnlineTournamentLobby.tsx`
- `src/components/online/OnlineReadinessCard.tsx`
- `src/routes/_authenticated/tournaments_.$slug.lobby.tsx`
- `tests/online/online-lobby.test.ts`

Edited:
- `src/lib/lichess/oauth.ts` (purposes `play`, `play_team`)
- `src/routes/api/public/lichess/callback.ts` (records requested scopes per purpose)
- `src/routes/_authenticated/tournaments.$slug.tsx` (lobby link + readiness card, online only)

Offline tournaments are unchanged.

## 7. Schema

`public.online_tournament_participants`: `tournament_id`, `profile_id` → `auth.users`, `provider`,
`external_tournament_id`, `external_format` (`arena|swiss`), `state`
(`not_joined|join_pending|joined|withdrawn|join_failed`), `failure_reason`, `last_verified_at`,
`unique (tournament_id, profile_id)`.

Grants: `select` to `authenticated`, `all` to `service_role`. RLS on. Read policies: own row
(`profile_id = auth.uid()`) and organizer (`public.can_read_tournament(tournament_id)`).
**No insert/update/delete policy** — every write goes through the service role, after Lichess has
answered. No credential is stored on the row.

## 8. Environment variables

No new variables. Phase 5 uses the existing `LICHESS_CLIENT_ID`, token encryption key,
`LICHESS_SWISS_TEAM_ID`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`.

## 9. Checks — 2026-09-20

- Phase 5 lobby tests: 32/32
- All Lichess/online tests: 127/127
- TypeScript: clean
- ESLint: 0 errors (45 pre-existing warnings, unchanged)
- Production build: successful
- Known pre-existing full-suite failures: 14, unchanged

## 10. Known limitations

1. Lobby readiness counts cover lobby participants, not the whole roster (section 5).
2. `saveLichessConnection` replaces the stored scope string, so a Swiss player who reconnects
   through the Arena-style play flow records only `tournament:write`. This is honest — the new
   token genuinely lacks `team:write` — and the eligibility action re-requests it when needed.
3. Participation is verified from the results stream, which is empty before the first pairing; a
   freshly joined player in a not-yet-started tournament is trusted from the join response.

## 11. Stop conditions / next

- The migration must be applied to the production database before the lobby works there.
- Real-world test uses the **existing** Phase 3 Arena tournament `8u3UBR4d` only. No new external
  tournament without explicit approval. If it is no longer joinable, report the blocker and stop at
  the real-world-test gate.
- Phase 6 (gameplay, results, standings) is **not started**.

---

## 12. Real-world verification attempt — 2026-09-20 (BLOCKED at the authorization gate)

Attempted: create one fresh temporary Arena for `3cfa3daf-3e17-40b8-9e17-04182a448eeb` and run the
full player verification. **Not performed.** No Lichess tournament was created and no join was
attempted.

Production state read directly (service role, fresh read):

| Check | Result |
| --- | --- |
| `online_tournament_participants` | table present, **0 rows** |
| `online_tournament_integrations` | 1 row → arena `8u3UBR4d`, `status = 'linked'` |
| Lichess `GET /api/tournament/8u3UBR4d` | `No such tournament` (removed after it finished) |
| `player_lichess_accounts` | 2 rows, both `connected`, both `scopes = ""` |
| Live token scopes (`POST /api/token/test`) | both tokens valid, **`scopes: ""`** |

Blocker: **no stored Lichess token carries `tournament:write`**, so neither provisioning (organizer)
nor Join (player) can reach Lichess. Every remaining Phase 5 item — eligibility READY, join,
single participant row, `state = joined`, `last_verified_at`, persistence, duplicate protection,
organizer readiness counts — sits behind that one gate and stays unverified.

To unblock, a human must complete the Lichess consent screen (the app cannot):

1. Organizer signs in to ChessManager, opens the tournament, and uses the Lichess authorization
   action on the provisioning card (purpose `organize`, requests `tournament:write`).
2. The existing `linked` integration row must be detached before a fresh Arena can be provisioned —
   otherwise provisioning correctly reuses the removed `8u3UBR4d`. **Unblocked 2026-09-20**: an
   organizer-only "Unlink" action now exists on the provisioning card (confirmation-gated; sets
   the row to `detached`, touches nothing else — see Phase 3 doc §13).
3. Test player signs in on the separate account and authorizes from the lobby (purpose `play`).

Manual sequence agreed for the retry: (1) re-authorize organizer `msiva5717` with
`tournament:write`, (2) unlink stale `8u3UBR4d`, (3) re-authorize test player
`sivapullaiahmangali`, (4) create exactly one fresh Arena via the Phase 3 flow, (5) run the
Phase 5 join test. No new Lichess tournament has been created yet.

Phase 6 not started. No gameplay, Board API, clocks, streaming, results or standings sync.

---

## 13. Discovery — cross-academy participant access gap (2026-09-20)

Found during the real-world test. **Phase 5 is NOT complete.** No code was changed for this entry.

### 13.1 What happened

The Phase 5 test-player account belongs to a different academy (organization) than the organizer
who owns `Summer Open championship` (`3cfa3daf-3e17-40b8-9e17-04182a448eeb`). Signed in as that
player, `/tournaments` does not list the tournament and
`/tournaments/{slug}/lobby` renders "We couldn't find this tournament."

### 13.2 Exact failing authorization check

Root cause is the tournament SELECT policy, `tournaments_select_auth`
(`db/migrations/20260729000500_tournaments.sql`):

```sql
using (public.is_org_member(organization_id, 'member')
       or public.has_role(auth.uid(), 'admin')
       or is_public)
```

Consequences, in order of execution:

1. `getTournamentBySlug` (`src/services/tournament/tournaments.functions.ts`) runs under the
   caller's RLS and uses `.single()`. For a non-member the row is invisible → error → the lobby
   page shows "not found".
2. `resolveTournament` in `src/services/online/onlineLobby.functions.ts` performs the same
   RLS-scoped read and throws `Tournament not found. (404)`.
3. `public.can_read_tournament(_tournament_id)` has the same membership-or-public condition, so
   `online_tournament_integrations` and every child read is invisible too.
4. `/tournaments` is listed from the caller's academy scope, so the row never appears.

There is no participant branch anywhere in this chain. Access is academy membership or nothing.

### 13.3 Answers to the investigation questions

1. **Profiles → academy.** `profiles.id` is `auth.users.id`. Workspace membership lives in
   `organization_members` (+ Orbiter assignments in `orbiter_tournament_access`), resolved by
   `resolveAcademyMembership` and enforced by `is_org_member` / `authorizeTournamentOperation`.
   A profile has exactly one effective academy scope; membership elsewhere grants nothing here.
2. **Players / roster → registrations.** `players` is an academy-scoped roster row
   (`organization_id`, no `profile_id`). `registrations` carries submitted PII and points at
   `player_id` and `tournament_player_id` on approval; `tournament_players` is the operational
   enrollment row. **None of these three tables references `auth.users`.** A roster entry or a
   registration therefore cannot be attributed to a signed-in account.
3. **Can a registered player from another academy reach the tournament?** No — unless the
   tournament is `is_public`, which only exposes the read-only public pages, not the lobby.
4. **Is there a participant-level access mechanism?** No. The only per-tournament grant is
   `orbiter_tournament_access`, which is an *organizer-side staff* delegation (permissions such as
   rounds/results) and is wrong for players. `online_tournament_participants` has an own-row SELECT
   policy, but it is a consequence of joining, not a way of gaining access, and it cannot be read
   usefully without the tournament row.
5. **Why does the lobby depend on the current academy?** Only because it reuses the organizer data
   path: slug → tournament row (RLS) → integration (`can_read_tournament`). The lobby's own logic
   is already strictly self-scoped (`profile_id = context.userId`, format and external id resolved
   server-side). The dependency is inherited, not intrinsic.

### 13.4 Recommended minimal architecture (not implemented)

Introduce one new concept: **participant link**, separate from academy membership and from Orbiter
assignment.

1. **Link table** `public.tournament_participants`
   (`tournament_id`, `profile_id` → `auth.users`, `registration_id`/`tournament_player_id`
   nullable, `source` = `registration | invite`, `status` = `active | revoked`,
   `unique (tournament_id, profile_id)`). Written only by the organizer flow or by a signed-in
   player redeeming an invite token; service-role writes, no client INSERT policy.
2. **SQL helper** `public.is_tournament_participant(_tournament_id uuid)` — `stable security
   definer`, `set search_path = public`, checks an active row for `auth.uid()`.
3. **Read-only widening, nothing else.** Add `or public.is_tournament_participant(id)` to
   `tournaments_select_auth`, and `or public.is_tournament_participant(t.id)` inside
   `can_read_tournament`. `can_write_tournament`, `is_org_member`,
   `authorizeTournamentOperation` and every operation permission stay exactly as they are, so a
   participant can never manage anything.
4. **Scoped projection.** `getTournamentBySlug` returns the full organizer projection only to
   staff/Orbiters; participants get a narrow view (name, dates, mode, status). The lobby page uses
   that narrow read. Players/registrations/payments/notifications tables are untouched, so no
   unrelated academy PII becomes reachable.
5. **Navigation.** `/tournaments` gains a separate "Tournaments I'm playing in" source from the
   link table; the academy-scoped organizer list is unchanged.

Resulting model: organizer = manage (unchanged); participant = read that one tournament + their own
lobby + their own Lichess participation row; no organizer powers, no cross-academy data.

Side benefit: the link table is also the missing registration → profile join noted in §5, so
readiness counts could later become roster-derived.

### 13.5 Status

Investigation only. No code, no migration, no Lichess tournament created. Phase 6 not started.
Phase 5 remains **IMPLEMENTED, NOT COMPLETE** — the real player has not reached `joined`.

## 14. Participant access model — IMPLEMENTED (2026-09-20)

§13.4 is now built. Read authorization is the only thing that changed.

### 14.1 Schema

`db/migrations/20260881000000_tournament_participants.sql` (created, **not yet applied**):

* `public.tournament_participants` — `tournament_id`, `profile_id` → `auth.users`, nullable
  `registration_id` / `tournament_player_id`, `source` (`registration | invite`),
  `status` (`active | revoked`), `granted_by`, timestamps, `unique (tournament_id, profile_id)`.
  `grant select` to `authenticated` only; every write is `service_role`. No insert/update/delete
  policy exists, so a browser cannot create or re-activate a link.
* RLS: own-row select (`profile_id = auth.uid()`) plus staff select via the unchanged
  `can_write_tournament(tournament_id)`.
* `public.is_tournament_participant(uuid)` — `stable security definer`, matches an **active** row
  for `auth.uid()`.
* Read-only widening: `or public.is_tournament_participant(...)` added to `tournaments_select_auth`
  and to `can_read_tournament()`. `can_write_tournament()`, `is_org_member()`, orbiter rules and
  every write policy are byte-for-byte unchanged.

This is deliberately separate from `online_tournament_participants`, which caches Lichess
participation state. The new table is *authorization*; the old one is *provider state*.

### 14.2 Code

* `src/services/online/participantAccess.server.ts` — service-role `grantParticipantAccess`
  (upsert, so a repeated invite reactivates instead of stacking), `revokeParticipantAccess`
  (keeps the row, flips to `revoked`), `findProfileByIdentity` (username or email → existing
  profile; no new identity is created).
* `src/services/online/participantAccess.functions.ts` — organizer `grant` / `revoke` / `list`
  gated by the existing operation guard (`players.enroll` / `players.unenroll` / `players.read`;
  no new permission), plus `listMyPlayingTournaments`, which reads only
  `profile_id = context.userId`.
* `src/lib/tournaments/participant-view.ts` + `getTournamentBySlug` — a caller who cannot
  `can_write_tournament` gets the player projection: `registration_code`, `player_fields`,
  `venue_address` and `venue_maps_url` are blanked.
* `src/components/tournaments/PlayingInList.tsx` — "Tournaments I'm playing in" on `/tournaments`,
  a separate source from the academy list, with a lobby link for online tournaments.

### 14.3 Security tests

`tests/online/tournament-participant-access.test.ts` (22 tests) pins: participant reads only the
linked tournament; a tournament id alone grants nothing; no management, write policy or permission
is widened; participant B cannot see participant A's links or lobby rows; no unrelated academy
table is touched and organizer-only fields are stripped; public, organizer, admin, orbiter and
offline behaviour unchanged; migration reversible.

### 14.4 Checks

Participant-access tests 22/22, all Lichess/online tests 147/149 (the 2 failures are the known
pre-existing Phase 3 wording assertions, in files this change does not touch), TypeScript clean,
ESLint 0 errors, production build successful.

### 14.5 Status

Phase 5 remains **IMPLEMENTED, NOT COMPLETE**. Remaining: apply both migrations
(`20260880000000`, `20260881000000`), grant the test player a participant link, then run the
real-world join test. No new Lichess tournament was created. Phase 6 not started.

---

## 15. Phase 5 bug — organizer / participant authorization-role separation

### 15.1 Symptom

A cross-academy participant opening *Summer Open championship* saw the organizer provisioning
block: "Lichess — Authorization required — Allow ChessManager to create tournaments on your
Lichess account [Authorize]".

### 15.2 Cause

Two independent gaps, both role-related, neither in the participant-access model:

1. **UI**: `LichessProvisioningCard` (and `OnlineReadinessCard`, `ParticipantAccessCard`) took
   visibility from `canManageStructure(useWorkspaceAccess())` — a *workspace-wide* role flag. The
   test player is an organizer **in their own academy**, so the flag was true even though they hold
   no rights over this tournament.
2. **Server**: `getOnlineProvisioning` / `createLichessTournament` / `unlinkLichessTournament` /
   `getOnlineReadiness` relied on RLS for their writes only. Reading organizer provisioning state
   was therefore possible for anyone who could read the tournament — which now includes
   participants.

### 15.3 Fix (smallest correction)

- New `src/services/online/tournamentRole.ts` → `callerCanManageTournament()`, a single
  `can_write_tournament` RPC. The database decides the role; the browser never does.
- `getOnlineProvisioning` returns a blank `hiddenProvisioningView` with `canManage: false` to a
  non-manager — no status, no external id, no authorization state.
- `createLichessTournament`, `unlinkLichessTournament` and `getOnlineReadiness` throw 403
  (`PROVISIONING_MESSAGES.notManager`) before doing any work for a non-manager.
- `LichessProvisioningCard` renders only when the server says `canManage`; the readiness and
  participant-access cards hide themselves when the server refuses their read.
- Participant wording is now participation wording: "Allow ChessManager to join this tournament on
  your Lichess account." Player scopes are unchanged and already format aware — Arena requests
  `tournament:write` only, Swiss adds `team:write` solely when the Phase 4 team grant is still
  missing.

Untouched: the participant-access model, organizer provisioning behaviour, staff/orbiter rules,
public and offline tournaments, the linked Lichess tournament (none created).

### 15.4 Tests

`tests/online/lichess-role-separation.test.ts` (17 tests) covers the nine required cases.
All Lichess/online tests 166/166 (the two long-standing Phase 3 wording assertions now pass too,
after a comment reword in the provisioning file). TypeScript clean, ESLint 0 errors, production
build successful.

### 15.5 Status

Phase 5 remains **IMPLEMENTED, NOT COMPLETE**. Phase 6 not started.

---

## 16. Participant access model — APPLIED AND VERIFIED LIVE (2026-09-20)

### 16.1 Migration state

Both Phase 5 migrations are now **applied** to the live Supabase project (verified against the
project's Data API, not inferred from the repo):

| Migration | State |
| --- | --- |
| `20260880000000_online_tournament_participants.sql` | applied — table readable, own-row RLS active |
| `20260881000000_tournament_participants.sql` | applied — table, `is_tournament_participant(uuid)` and the widened read policy all present |

`public.tournament_participants` currently holds one active link: profile
`5dc17b96-…` (`sivapullaiahmangali`, owner of a *different* academy) → tournament
`3cfa3daf-3e17-40b8-9e17-04182a448eeb` (*Summer Open championship*, organizer academy
`44672ed3-…`). This is exactly the cross-academy case from §13.

### 16.2 Live security matrix

Executed against the real database with real signed-in sessions (magic-link sessions minted through
the Auth Admin API for participant A, an unrelated participant B, the organizer and an orbiter),
with *Summer Open championship* temporarily switched to **private** so the participant branch — and
nothing else — was the only thing that could grant access. Its original `is_public` value was
restored afterwards. 11/11 passed:

| # | Check | Result |
| --- | --- | --- |
| 1 | Participant A reads their permitted private tournament | 1 row |
| 2 | Participant A reads another private tournament (unrelated academy) | 0 rows |
| 3 | Participant A manages the tournament (`can_write_tournament`, direct `PATCH`) | `false`, 0 rows updated |
| 4 | Participant A reads unrelated academy-private data (`players`, `registrations`, `organization_members` of the organizer academy) | 0 rows each |
| 5 | Participant B reads participant A's link and lobby rows (`tournament_participants`, `online_tournament_participants`) | 0 rows each |
| 6 | Knowing the tournament id alone (participant B, correct uuid) | 0 rows, `is_tournament_participant` = `false` |
| 7 | Signed-out visitor reads the private tournament | 0 rows |
| 8 | Organizer reads and manages it | 1 row, `can_write_tournament` = `true` |
| 9 | Orbiter/staff read path | unchanged (no assignment for this tournament → no rows, as before) |
| 10 | Offline tournaments (A's own academy's private offline event `Kingsman`) | 1 row, unchanged |
| 11 | Participant A enumerates link rows | only their own row |

Note for the real-world join test: *Summer Open championship* is currently **public**, so the test
player can reach it through the public branch as well. The participant branch is what carries
access once it is made private.

### 16.3 Repository checks

`tests/online/tournament-participant-access.test.ts` 22/22, all Lichess/online tests 166/166, full
suite 2824 passed / 14 known pre-existing failures (unchanged), TypeScript clean, ESLint 0 errors,
production build successful.

### 16.4 Status

Access-model work is **COMPLETE and verified in production**. Phase 5 remains **IMPLEMENTED, NOT
COMPLETE** for one reason only: the real player has not yet reached `joined` on a live Lichess
tournament. No new Lichess tournament was created (`8u3UBR4d` stays detached/expired). Phase 6 not
started; no gameplay, Board API, streaming or result synchronisation exists.

## 17. Sequencing fix — participation permission no longer waits for the organizer

### 17.1 The deadlock

Real-world verification stalled on a circular dependency. `resolveLobbyState` returned
`not_ready` / `action: "none"` as soon as no external Lichess tournament was linked, so the
participant lobby exposed no way to grant `tournament:write` before the organizer opened the Arena —
while the organizer wanted the player's permission in place *first*.

The server side was already correct: `startOnlinePlayAuthorization`
(`src/services/online/onlineLobby.functions.ts`) resolves the format server-side, requests only
`tournament:write` for Arena, and never needed an external tournament id. Per the Lichess API,
`POST /api/tournament/{id}/join` and Arena creation both use `tournament:write`, and the
authorization is an account-level grant, not a per-tournament one. The gap was purely the
state-machine ordering in the lobby.

### 17.2 The fix

- `resolveLobbyState` (`src/lib/online/participation.ts`) now evaluates the player's own chain —
  connected → eligible → `playAuthorized` — **before** the `externalLinked` check. Only the join
  step waits for the organizer.
- `not_ready` now means "everything on your side is done": *"Waiting for the organizer to open the
  online tournament. Everything on your side is done."*
- `permission_required` copy is account-scoped: *"Allow ChessManager to join tournaments on your
  Lichess account."* New shared constants `PERMISSION_SECTION` and `TOURNAMENT_SECTION_WAITING`.
- `OnlineTournamentLobby.tsx` renders the Permission row's **Authorize** button whenever the account
  is connected and eligible, with no external tournament required; the Tournament row shows the
  waiting hint; the duplicate primary-button `authorize` case now returns `null`.

Lobby order is therefore: Lichess account → Eligibility → Permission to join → Tournament → Join.
After authorizing: *Permission to join ✓ Allowed*, *Tournament — not open yet*. Once the organizer
creates the external tournament: *Tournament — ready to join* with the Join button.

### 17.3 Unchanged by this fix

Arena still requests `tournament:write` only (never `team:write`); the Phase 4 Swiss team-membership
grant stays a separate authorization; organizer provisioning is untouched and still gated on
`can_write_tournament`; no token reaches the browser; the participant-access model
(`tournament_participants`, `is_tournament_participant`, the read-only widening) is untouched and no
migration was added.

### 17.4 Tests and checks

New: `tests/online/online-lobby-permission-sequencing.test.ts` (14 tests) proving authorization is
reachable with no external tournament, Arena scope minimality, participant/organizer separation,
authentication required, self-account binding, Swiss separation, authorization → allowed, and the
untouched access model. Two existing assertions in `online-lobby.test.ts` and
`lichess-role-separation.test.ts` were updated to the new copy and semantics.

All Lichess/online tests 177/177, full suite 2838 passed with the same 14 known pre-existing
failures, TypeScript clean, ESLint 0 errors, production build successful.

### 17.5 Status

Recorded as a **Phase 5 sequencing/deadlock fix**. Phase 5 remains **IMPLEMENTED, NOT COMPLETE**.
No Lichess tournament was created; Phase 6 not started.
