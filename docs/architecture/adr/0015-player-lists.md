# ADR-0015 — Player Lists (Reusable Enrollment Groups)

Status: Accepted
Date: 2026-07-29

## Context

Enrolling players into a tournament previously meant loading every player in
the organization into the browser and ticking checkboxes. That does not scale
past a few hundred players, and organizers repeatedly enroll the *same* groups
("Sunday Rapid Players", "Under-12", "Team A") tournament after tournament.

Clubs already exist, but a club models a real-world organization a player
belongs to — a player has one club. An organizer's working groups are
arbitrary, overlapping, and ad hoc.

## Decision

### 1. Player Lists are separate from Clubs

| | Club | Player List |
|---|---|---|
| Meaning | Real-world affiliation | Organizer's reusable selection |
| Cardinality | A player has 0..1 club | A player belongs to many lists |
| Lifetime | Long-lived, factual | Disposable, editable, duplicable |
| Used for | Reporting, display, filters | Fast enrollment |

Overloading clubs would have forced many-to-many club membership and destroyed
the "one club per player" reporting semantics. Two new tables instead:

- `player_lists (id, organization_id, name, description, created_by, created_at, updated_at)`
- `player_list_members (player_list_id, player_id)` — composite PK, cascade
  delete from both parents, which makes duplicate membership impossible at the
  database level.

Both are organization-scoped with RLS mirroring `players`
(`is_org_member(organization_id, 'member')` or `has_role(auth.uid(), 'admin')`),
with explicit grants. No existing table, policy, or constraint changed.

### 2. Enrollment workflow

Enrollment is now source-driven. The split button offers:

```text
Enroll Players ▼
  • From Player List
  • From Previous Tournament
  • From All Players
  • Import CSV
```

All three interactive sources render the *same* `PlayerPicker` component; only
the candidate scope differs (`playerListId`, `sourceTournamentId`, or the whole
organization). The organizer loads the source, deselects anything unwanted, and
enrolls.

Duplicate protection is layered:

1. `mergePlayerIds` collapses duplicate ids inside a selection.
2. `planEnrollment` drops ids already on the roster, so re-applying a list is a
   no-op rather than an error.
3. `tournament_players` keeps its `unique (tournament_id, player_id)` constraint
   as the final guarantee.

CSV import reuses the existing parser; `bulkCreatePlayers` now returns the
inserted ids so freshly imported players can be enrolled in the same action.

The last used source (kind + id + label) is persisted in `localStorage`, so the
primary button re-opens where the organizer left off.

### 3. Scalability

Nothing loads "all players" into the browser. `searchPlayersPage` performs
search, club / federation / rating-range / player-type filtering, enrolled vs
not-enrolled filtering, ordering and `limit`/`offset` pagination **in
Postgres**, returning a 50-row page plus an exact total. Indexes on
`players(organization_id)`, `players(lower(name))` and `players(club_id)` back
the common paths; `player_list_members(player_id)` backs list-scoped queries.
This keeps a 10,000+ player organization at a constant, small payload per page.

Business logic stays pure and unit tested in `enrollment-sources.ts`; server
functions only do I/O.

## Consequences

- Two additive tables; no changes to the Pairing, Results, or Standings
  engines, and no changes to existing schema objects.
- Client-side `filterPlayers` mirrors the server filter exactly so already
  loaded pages (list detail) behave identically to server-side search.
- Lists are organizer conveniences, not tournament state: deleting a list never
  affects a roster that was enrolled from it.
