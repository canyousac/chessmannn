# ADR-0017 — Event & Multi-Section Architecture

Status: Accepted (Phase 13)

## Context

Organizers run chess festivals: one banner event ("Hyderabad Chess Festival
2026") with several independent competitions inside it (Rapid Open, Blitz,
Under-9, Women, Senior). Before Phase 13 the only unit in the system was a
tournament, so a festival had to be modelled as a set of unrelated tournaments
with duplicated venue/date metadata and no shared registration.

## Decision

Introduce an `events` table as an **organizational** container above
tournaments, and add a nullable `tournaments.event_id`.

### Why Event is separate from Tournament

A festival and a competition have different lifecycles and different fields.
An event has a venue, a city, a schedule window, a website and a contact; a
tournament has rounds, a pairing system and tiebreaks. Folding both into one
table would have forced nullable "festival-only" columns onto every tournament
and produced a status enum that means two different things. A separate table
also keeps event-level permissions and the public `/event/{slug}` page free of
any coupling to the pairing surfaces.

### Why Tournament remains the pairing unit

Pairings, results, standings and tiebreaks are all defined per competition, not
per festival (ADR-0002, ADR-0003, ADR-0013). A section is therefore a plain
tournament row with `event_id` set. No engine reads `events`, and the Pairing,
Results and Standings engines are untouched by this phase. Event statistics are
derived by a cheap read of stored pairings/results
(`scoreboardFromPairings`) that deliberately does not rank with tiebreaks —
official ranking stays on the section page.

### Shared information

A section inherits `venue`, `start_date` and `end_date` from its event when its
own values are null; setting them on the section overrides the inherited value.
Resolution is a pure function (`resolveSectionInfo`) applied on read, so
changing the event venue propagates without any data rewrite.

### Shared registration

Registration selects players once, then chooses target sections. Enrollment
writes `tournament_players` rows — the same table the standalone flow uses —
reusing existing `players` records. `planSharedRegistration` filters out
already-enrolled pairs, so re-running the flow is idempotent and never
duplicates a player inside a section.

### Backward compatibility

`event_id` is nullable and defaults to null. Every existing tournament stays a
standalone tournament, keeps its `/t/{slug}` URL, and needs no data migration.
Deleting an event is refused while it still has sections; detaching a section
only clears `event_id` and leaves the tournament fully intact.

### Performance

The event detail page loads the event and its section list only. Per-section
statistics are fetched lazily, one query per section, and are triggered
explicitly by the organizer — a twenty-section festival opens without touching
any round data.

## Consequences

- Two additional public tables' worth of policies to maintain (`events` plus
  the extended `tournaments` columns); both follow the existing
  `is_org_member` / `has_role` pattern, with anon SELECT limited to non-draft
  events.
- Event-level standings across sections are explicitly out of scope; if ever
  required they must be a new derived report, never a stored aggregate.
