# ChessManager Online Tournaments — Phase 3: Lichess tournament provisioning

**Phase:** 3 of 12
**Status:** ✅ **COMPLETE — 2026-09-20.** Real browser verification succeeded: the organizer
authorized `tournament:write` in a real browser flow and created a real Lichess Arena tournament
from ChessManager. The mapping was verified by direct service-role reads of the production
database (see *9.3*): exactly one `online_tournament_integrations` row, `provider = 'lichess'`,
`external_tournament_id = '8u3UBR4d'`, `external_tournament_type = 'arena'`, `status = 'linked'`;
the mapping persists across fresh reads and no duplicate rows exist (the table holds exactly 1 row
in total). The earlier scope-detection defect fix (see *9.2*) is what unblocked this: ChessManager
records the permission it *requested* against its single-use server-minted authorization state and
does not rely on Lichess returning granted-scope data in the callback.

One open item remains, by design:

- **Swiss — the intended production format — remains a documented decision gate and is not
  implemented.** See *3. Swiss decision gate*. Arena exists only as a technically labeled
  provisioning smoke test and is not the production format.

**Migration status:** none required — Phase 2's `online_tournament_integrations` is sufficient.
**Next phase:** Phase 4 — **not started; do not start Phase 4 automatically.**

---

## 1. Objective and scope

Create the Lichess tournament that corresponds to a ChessManager online tournament through the
official Lichess API, and persist the returned external tournament ID.

**In scope:** organizer authorization, a server-side Lichess provider, the provisioning server
functions, idempotency, and one minimal organizer control.

**Explicitly not implemented** (strict stop list, verified by test): player enrollment, Lichess team
membership automation, chess board, Board API gameplay, game streaming, result synchronization,
standings synchronization, polling.

---

## 2. Pre-code finding — Arena vs Swiss on the Lichess API

Recorded before any code was written, from the official Lichess documentation:

| Format | Endpoint | Who may create it |
| --- | --- | --- |
| Arena | `POST /api/tournament` | any account holding a `tournament:write` token |
| Swiss | `POST /api/swiss/new/{teamId}` | **only a leader of the team `{teamId}`** |

Swiss tournaments on Lichess **always belong to a team** (https://lichess.org/swiss). There is no
generic, team-less Swiss creation endpoint. A plain connected Lichess account therefore **cannot**
create a Swiss tournament. The assumption that it could — implicit in the Phase 2 plan's "Swiss
first" note — is incorrect and is corrected here.

---

## 3. Swiss decision gate — BLOCKED

The phase rules forbid silently switching the production architecture from Swiss to Arena.
The gate was reached and the outcome is: **stop and document**.

- ChessManager has **no Lichess team**, and no team ID is configured (`LICHESS_SWISS_TEAM_ID` is
  unset in this environment).
- Establishing one is a **product/ops decision**, not a code change: someone must own a Lichess
  team, the organizer's account must be a **leader** of it, and the token must additionally carry
  `team:lead`.
- Therefore Swiss creation is **implemented but disabled**. The server refuses a Swiss request
  when no team is configured, and the UI states the reason.

**Arena is a technically labeled provisioning smoke test only.** It exists to prove the
create-and-persist path end to end. It is **not** the final production format, and nothing in the
code or UI claims it is. The label appears in the data (`external_tournament_type = 'arena'`), in
the shared copy, and in this document.

---

## 4. Organizer authorization and OAuth scopes

Phase 1 deliberately requested **no scopes at all** (`LICHESS_SCOPES = []`) — identity only. That
grant cannot create anything, so creation requires **explicit re-authorization**.

| Scope | Requested | Why |
| --- | --- | --- |
| `tournament:write` | ✅ yes, Phase 3 | the minimum Lichess requires to create a tournament |
| `team:lead` | ❌ no | only needed for Swiss, which is blocked; not requested until Swiss opens |
| anything else | ❌ no | Phase 1's scope-less grant is unchanged for players |

Security properties, unchanged from Phase 1 and enforced here:

- Re-authorization is a **separate, deliberate organizer action**. `startLichessConnection` takes a
  `purpose`; the default remains the scope-less player grant, so a player connecting an account is
  never silently upgraded.
- The same PKCE + single-use state flow is reused; nothing in Phase 1's security was weakened.
- Tokens stay **encrypted at rest** in `player_lichess_accounts` (Phase 1) and are decrypted only
  inside a server handler. **No token ever reaches the browser**, appears in a log line, or is
  written to `online_tournament_integrations`.

---

## 5. Files changed

New:
- `src/lib/lichess/provisioning.ts` — pure, browser-safe rules: organizer scopes, Swiss gating,
  the idempotency decision, request-body builders, error→copy mapping, URL/name helpers.
- `src/services/lichess/lichessTournament.server.ts` — server-only Lichess provider.
- `src/services/online/onlineProvisioning.functions.ts` — `getOnlineProvisioning`,
  `createLichessTournament`.
- `src/components/online/LichessProvisioningCard.tsx` — the organizer control.
- `tests/online/lichess-provisioning.test.ts` — 23 focused tests.

Modified:
- `src/lib/lichess/oauth.ts` — `buildLichessAuthorizeUrl` accepts an optional `scope` (default
  unchanged: no scope).
- `src/services/lichess/lichess.functions.ts` — `startLichessConnection` accepts
  `purpose: "identity" | "organizer"`.
- `src/routes/_authenticated/tournaments.$slug.tsx` — renders the card for `mode === "online"`.

Routes: **no new routes.** Migrations: **none.**

---

## 6. Provider design

`lichessTournament.server.ts` is server-only and never imported at module scope by client-reachable
code — both server modules are loaded with `await import(...)` inside handlers.

- **Rate limits:** all provider calls pass through a per-worker promise queue, so requests are
  issued **one at a time**. HTTP 429 is surfaced as a distinct, retry-later failure and never
  retried in a tight loop. A 15 s timeout bounds each request.
- **Requests:** form-encoded POST to `/api/tournament` (Arena) or
  `/api/swiss/new/{teamId}` (Swiss, team-scoped and URL-encoded).
- **Responses** are normalized to `{ externalId, format, url }`, tolerating both a top-level `id`
  and a nested `tournament.id`. The error body is read and **discarded**; it is never logged or
  returned.
- **Errors** map to human copy: 401/403 → re-authorize, 400/422 → check settings, 429 → rate
  limited, 5xx → Lichess temporarily unavailable.

---

## 7. Persistence and idempotency

Uses the existing Phase 2 table `online_tournament_integrations`. Every write goes through
`context.supabase`, so Phase 2's RLS (`can_read_tournament` / `can_write_tournament`) authorizes it —
a user cannot provision for someone else's tournament.

A row reaches `status = 'linked'` **only after Lichess confirms creation**, and is written in one
statement together with `provider = 'lichess'`, `external_tournament_id`,
`external_tournament_type` and `tournament_id`. No token is stored on this row.

Idempotency, exercised by test:

| Situation | Behaviour |
| --- | --- |
| Already linked (refresh, retry after success, re-click) | returns the existing mapping, `reused: true`; **no second Lichess call** |
| A claim in flight (two organizer tabs, double click) | rejected with "already being created"; the claim is a conditional update, so only one tab wins |
| Stale claim (>2 min, e.g. a worker died mid-flight) | may be retried |
| Provider call failed | row marked `failed` with **no** external ID — never a false success |
| Save failed *after* Lichess created the tournament | recorded as failed **with** the external ID, and the organizer is told to contact support rather than retry — this is the one case that must not auto-retry |

Authorization is checked **before** the claim is taken, so an unauthorized attempt leaves no row.

---

## 8. UI

The existing `/tournaments` experience is untouched. On an online tournament's page only, a single
section appears: **Not created** → `[Create on Lichess]` (or an authorize button when the organizer
has not yet granted `tournament:write`); **Created** → `✓ Lichess tournament created` with a link to
the public Lichess URL. Swiss unavailability is stated in plain words. The browser receives only a
small safe view — never a raw Lichess response, a token, a stack trace or a secret.

---

## 9. Verification results

These are the pre-fix results (2026-09-19). For the post-fix results, see *9.2*.

| Check | Result |
| --- | --- |
| `bunx tsgo --noEmit` | ✅ 0 errors |
| `bun run lint` | ✅ 0 errors (45 pre-existing warnings) |
| `bun run build` | ✅ success (Vercel/Nitro preset) |
| `bunx vitest run tests/online tests/lichess` | ✅ 39/39 passed |
| Full suite | 2697 passed / 14 failed — **no new failures**; all 14 are the pre-existing baseline recorded at Phase 1/2 closure |

### 9.1 Real external tournament test — attempted 2026-09-19, **NOT VERIFIED**

The owner reports completing the browser test. The production database was then read directly with
the service role key (RLS bypassed, so this is the unfiltered truth). **The Arena provisioning test
is NOT marked VERIFIED**, because no external tournament exists.

Production state, read 2026-09-19 18:22 UTC:

| # | Question | Answer from the database |
| --- | --- | --- |
| 1 | Was a Lichess tournament actually created? | **No.** |
| 2 | Exact external Lichess tournament ID | **None — no ID exists.** |
| 3 | External tournament type | **None** (no `arena`, no `swiss` row). |
| 4 | `online_tournament_integrations` row | **No row.** `Content-Range: */0` — the table holds **0 rows** in total; filtering by `tournament_id = 3cfa3daf-…` also returns `[]`. |
| 5 | Does the mapping persist across a fresh read? | **Not applicable — there is nothing to persist.** Two independent fresh reads both returned `[]`. |
| 6 | Does repeating Create avoid a duplicate? | **Not demonstrated against real Lichess.** Zero rows means zero duplicates, but that is a vacuous pass; the guarantee remains proven only by the unit tests. |

Supporting rows (no secret values read or printed):

- `tournaments`: `3cfa3daf-3e17-40b8-9e17-04182a448eeb`, "Summer Open championship",
  `mode = 'online'`, `status = 'draft'`, `owner_id = 4719b209-…` — intact and unaffected.
- `player_lichess_accounts`: exactly one row, `lichess_username = 'msiva5717'`,
  `profile_id = 4719b209-…` (**the same profile that owns the tournament**),
  `connection_status = 'connected'`, `connected_at = 2026-09-19T18:19:31Z` — i.e. the account was
  **freshly reconnected during the owner's test**, so the browser flow did run.
- **`scopes` is the empty string** on that row.
- `lichess_oauth_states`: empty — no pending or abandoned authorization left behind.

**Root cause of the failed test (defect, not organizer error).** The provisioning code decides
whether an organizer may create a tournament by reading the `scopes` column, but that column is
populated from the `scope` field of the Lichess token response — and **Lichess's token endpoint does
not return a `scope` field**. The stored value therefore falls back to the empty string no matter
what the organizer approved. Consequences observed exactly as the data shows:

- `hasOrganizerScope("")` is `false` → `needsAuthorization` stays `true`;
- the card keeps showing **Authorize tournament creation** and never reveals **Create on Lichess**;
- so the create call was never reachable, no Lichess request was made, and — correctly — **no
  false-success row was written**. The failure mode is a blocked organizer, not corrupted data.

The idempotency, RLS and no-false-success behaviours are unaffected by this defect; the
authorization *capability check* is the single broken link.

### 9.2 Authorization capability fix — implemented and tested 2026-09-20

**Root cause (as diagnosed in §9.1):** the implementation incorrectly expected Lichess to return
the granted OAuth scope in the callback. Lichess's token endpoint returns no `scope` field, so the
stored `scopes` was always empty and the create path was unreachable.

**Fix (implemented):** ChessManager now records the permission it *requested* against its
single-use server-minted authorization state, and derives organizer capability from that record.
It does **not** rely on Lichess returning granted-scope data in the callback.

**UI state progression:** Authorization required → Authorization complete → Create on Lichess →
Tournament created.

**Permission failure behaviour:** if Lichess reports the permission as missing when creation is
attempted, the organizer is told **reauthorization is required**. No fake integration record is
written and there is **no automatic retry** — the organizer must re-authorize deliberately.

**Idempotency (unchanged, still enforced):** refresh, repeated clicks and two open tabs cannot
create duplicate tournaments — the conditional single-winner claim and linked-mapping reuse from
§7 are unaffected by this fix.

**Test results after the fix:**

| Check | Result |
| --- | --- |
| `bunx vitest run tests/online tests/lichess` (Lichess-related) | ✅ 61/61 passed, including **10 new authorization/create tests** |
| `bunx tsgo --noEmit` | ✅ 0 errors |
| `bun run lint` | ✅ 0 errors (45 pre-existing warnings) |
| `bun run build` | ✅ success (Vercel/Nitro preset) |
| Full suite | 14 failures — all belong to the **pre-existing baseline** recorded at Phase 1/2 closure; none new |

### 9.3 Real external tournament test — VERIFIED 2026-09-20

The owner re-ran the real browser test after the §9.2 fix. **Real browser authorization succeeded**
and **real Lichess Arena tournament creation succeeded**. The production database was then read
directly with the service role key (RLS bypassed, so this is the unfiltered truth), twice:

| # | Question | Answer from the database |
| --- | --- | --- |
| 1 | Was a Lichess tournament actually created? | **Yes.** |
| 2 | Exact external Lichess tournament ID | **`8u3UBR4d`** — resolves at https://lichess.org/tournament/8u3UBR4d |
| 3 | External tournament type | **`arena`** |
| 4 | `online_tournament_integrations` row | **Exactly one row** for ChessManager tournament `3cfa3daf-3e17-40b8-9e17-04182a448eeb` ("Summer Open championship"): id `d53e2a9a-135a-4822-a62e-c60453ed429e`, `provider = 'lichess'`, `status = 'linked'`, created 2026-09-20T00:11:16Z. The whole table holds **exactly 1 row**. |
| 5 | Does the mapping persist across a fresh read? | **Yes.** A second, independent read returned the identical row. |
| 6 | Does re-opening / repeating Create avoid a duplicate? | **Yes.** Only one mapping row exists for the tournament and only one row references external ID `8u3UBR4d`; no duplicate integration rows exist anywhere in the table. |

Verification details:

- ChessManager tournament: **Summer Open championship** (`3cfa3daf-3e17-40b8-9e17-04182a448eeb`).
- Lichess tournament: **Summer Open championship Arena**, external ID **`8u3UBR4d`**,
  https://lichess.org/tournament/8u3UBR4d, organizer **msiva5717**.
- The row metadata records `clockTime: 3`, `clockIncrement: 2` (3+2 Blitz), 60 minutes, unrated.

**Phase 3 is COMPLETE.**

---

## 10. Phase outcome and what remains

Phase 3 closed on 2026-09-20 with the real Arena provisioning test verified (§9.3):

1. ✅ Organizer authorized `tournament:write` in a real browser flow.
2. ✅ **Create on Lichess** created a real Arena tournament.
3. ✅ External ID `8u3UBR4d` verified against the production database; the mapping persists across
   fresh reads; re-opening the tournament created no duplicate.
4. ✅ No duplicate integration rows exist.

**Do not start Phase 4 automatically.** Phase 4 (player enrollment and Lichess mapping) begins
only on an explicit instruction from the owner.

**Future Phase 6 consideration:** the verified test tournament is **3+2 Blitz**. The production
ChessManager-hosted gameplay time control must be separately validated against Lichess's **Board
API** before committing to production game UX (see the Phase 6 hard gate in the master plan).

To open Swiss: create/own a Lichess team, make the organizer a **leader**, set
`LICHESS_SWISS_TEAM_ID`, and re-authorize including `team:lead`. **Swiss remains a documented
decision gate — it is not implemented here, and no Swiss (or any) player enrollment is
implemented.**

---

## 11. Known limitations and deferred work

- Arena settings are fixed defaults (3+2, 60 minutes, unrated, standard); no organizer-facing form.
- ChessManager's own dates, time control and rounds are not yet mapped onto the Lichess tournament.
- The request queue is per worker instance, not global; the database claim, not the queue, is what
  actually prevents duplicates.
- ~~No detach/recreate flow~~ — **added 2026-09-20**: organizer-only `unlinkLichessTournament`
  server function + "Unlink" action on the provisioning card (see section 13 below).
- Deferred to later phases: enrollment (4), gameplay, result and standings sync — none are started.

---

## 12. Re-provisioning attempt — 2026-09-20 (BLOCKED, no tournament created)

One fresh temporary Arena was approved for the Phase 5 real-world test (reusing ChessManager
tournament `3cfa3daf-3e17-40b8-9e17-04182a448eeb`, "Summer Open championship"). It was **not
created**. No new Lichess tournament exists; `online_tournament_integrations` is unchanged and
still points at the removed arena `8u3UBR4d` with `status = 'linked'`.

Two blockers, both outside code:

1. **No token holds `tournament:write`.** Both connected accounts
   (`msiva5717`, `sivapullaiahmangali`) were checked live against
   `POST https://lichess.org/api/token/test`: each token is valid and unexpired but reports
   `scopes: ""` — identity only. `createLichessTournament` therefore stops at
   `PROVISIONING_MESSAGES.needsAuthorization` (403) before any Lichess call. This is limitation #2
   in the Phase 5 doc observed in production: a later identity-only reconnect replaced the original
   organizer grant. Only the account owner can restore it, through the Lichess consent screen.
2. **No detach/recreate path** (limitation above). With a `linked` row present,
   `decideProvisioning` returns `reuse` and hands back the dead `8u3UBR4d`. Re-provisioning the
   same ChessManager tournament requires the integration row to be detached first.

No architecture was changed, and no Swiss tournament was created.

---

## 13. Unlink (detach) action — 2026-09-20

Added the minimum safe organizer-only way to remove a stale external mapping, built for the
removed Arena `8u3UBR4d` still recorded against `3cfa3daf-3e17-40b8-9e17-04182a448eeb`:

- Server: `unlinkLichessTournament` in `src/services/online/onlineProvisioning.functions.ts`.
  Same authorization as creation (`requireSupabaseAuth` + Phase 2 RLS write policies — only an
  organizer with write access to the tournament passes). It moves the integration row to the
  Phase 2 `detached` status with a compare-and-swap on the previous status, records
  `detached_at` / `detached_by` in `metadata`, and keeps the old external id as history.
  A fresh (non-stale) `linking` claim is refused with 409 so an in-flight creation is never
  orphaned; stale claims may be detached.
- It never calls Lichess, never reads a token, never creates anything, and never touches the
  ChessManager tournament, players or enrollments. Detaching releases the
  `status <> 'detached'` unique index, so a later deliberate create can claim the slot.
- UI: an "Unlink" button on `LichessProvisioningCard`, shown only when `canManage` and an
  active link exists, behind an AlertDialog confirmation. No automatic recreation follows.

The stale `8u3UBR4d` mapping itself is **not yet detached** — that manual step awaits the
organizer's re-authorization with `tournament:write`.
