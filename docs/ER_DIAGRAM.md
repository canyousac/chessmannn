# ER Diagram

Source of truth: [DATABASE_DESIGN.md](./DATABASE_DESIGN.md). Regenerate whenever the schema changes.

```mermaid
erDiagram
  auth_users ||--o| profiles : "1:1"
  auth_users ||--o{ user_roles : "has"
  auth_users ||--o{ organizations : "owns"
  auth_users ||--o{ organization_members : "member of"

  organizations ||--o{ organization_members : "has"
  organizations ||--o{ clubs : "contains"
  organizations ||--o{ players : "owns"
  organizations ||--o{ tournaments : "hosts"
  organizations ||--o{ events : "hosts"

  events ||--o{ tournaments : "sections (nullable event_id)"

  clubs ||--o{ players : "affiliates"

  organizations ||--o{ player_lists : "owns"
  player_lists ||--o{ player_list_members : "has"
  players ||--o{ player_list_members : "belongs to"

  tournaments ||--o{ tournament_players : "roster"
  tournaments ||--o{ rounds : "schedules"
  tournaments ||--o{ player_round_state : "raw facts"
  tournaments ||--o{ history_log : "audit"

  players ||--o{ tournament_players : "enrolled"
  players ||--o{ pairings : "white/black"
  players ||--o{ player_round_state : "state"

  rounds ||--o{ pairings : "has"
  pairings ||--|| results : "records"

  tournaments ||--o| playoffs : "optional playoff"
  playoffs ||--o{ playoff_players : "seeds"
  playoffs ||--o{ playoff_rounds : "bracket levels"
  playoff_rounds ||--o{ playoff_matches : "has"
  playoff_matches ||--o| playoff_matches : "advances winner to"
  players ||--o{ playoff_players : "selected"
  players ||--o{ playoff_matches : "white/black/winner"
```

Notes:
- `auth_users` is Supabase's `auth.users` (not in `public`).
- `results` is 1:1 with `pairings` (unique FK).
- `player_round_state` stores raw per-round facts (color, opponent, result, floated); standings are computed from it on read — never cached.
- `player_list_members` is a pure join table (composite PK); a player may belong to many player lists, unlike `clubs` which is a single affiliation.
- `tournaments.event_id` is nullable: a tournament is either a standalone competition or a section of an event. Sections inherit venue/dates from the event unless they override them.
- The playoff tables are an independent layer (ADR-0018): a tournament may have
  no playoff at all, and playoff matches are never written to
  `rounds`/`pairings`/`results`, so Swiss standings and tiebreaks are unaffected.
  `playoffs (tournament_id, purpose)` is unique, so one bracket per purpose
  (champion, qualifier, placement, custom).
- Final Results (Phase 14.1, ADR-0019) add no entities: they are a pure function
  of derived standings and the playoff bracket, computed on read and never
  stored.
- Phase 14.3 (ADR-0020) adds no tables and no columns. An auto-drafted playoff
  is an ordinary `playoffs` row with `status = 'draft'`; the requirement verdict
  itself is derived from the standings on read.

- Phase 2.1 (ADR-0027) adds the registration intake layer:
  `registration_forms` (scoped to a tournament and/or an event) →
  `registration_form_fields` (ordered dynamic field descriptors) →
  `registrations` (submitted answers) → `registration_events` (append-only
  lifecycle audit). Approval links a registration to a `players` row and to the
  `tournament_players` row it creates, so the pairing engine keeps reading
  exactly what it reads today. Waiting-list position and capacity counts are
  derived from `registrations.sequence` and `status` on read, never stored.
