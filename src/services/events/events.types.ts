import type { AssignmentInfo } from "@/services/academy/cross-org-assignments";
export type EventStatus = "draft" | "published" | "running" | "completed" | "archived";

/** Row shape of `public.events`. */
export interface EventRecord {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  description: string | null;
  venue: string | null;
  venue_address: string | null;
  venue_maps_url: string | null;
  city: string | null;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
  website: string | null;
  contact_email: string | null;
  status: EventStatus;
  /** Set while archived (organizational only; status is untouched). */
  archived_at?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventSummary extends EventRecord {
  section_count: number;
  /** Set only for events reached through an Arbiter grant in another organization. */
  assignment?: AssignmentInfo | null;
}

/**
 * Lightweight projection of a tournament acting as an event section. Deliberately
 * cheap: statistics are loaded separately (lazily) so opening an event with 20
 * sections does not fan out into 20 snapshot reads.
 */
export interface EventSection {
  id: string;
  name: string;
  slug: string;
  status: string;
  is_public: boolean;
  num_rounds: number;
  current_round: number;
  pairing_system: string;
  player_count: number;
  /** Per-section overrides. NULL = inherit from the event. */
  venue: string | null;
  start_date: string | null;
  end_date: string | null;
}

/** Venue/schedule actually shown for a section after inheritance is applied. */
export interface ResolvedSectionInfo {
  venue: string | null;
  start_date: string | null;
  end_date: string | null;
  /** Which fields came from the event rather than the section itself. */
  inherited: { venue: boolean; start_date: boolean; end_date: boolean };
}

export interface EventStats {
  sections: number;
  players: number;
  games: number;
  completedSections: number;
  activeSections: number;
}

export interface EventSectionStats {
  tournament_id: string;
  players: number;
  games: number;
  status: string;
  champion: string | null;
}

export interface PublicEventSection {
  name: string;
  slug: string;
  status: string;
  is_public: boolean;
  num_rounds: number;
  current_round: number;
  player_count: number;
  venue: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface PublicEventSnapshot {
  event: Omit<EventRecord, "organization_id" | "created_by">;
  sections: PublicEventSection[];
  fetched_at: string;
}

/**
 * Typed result of a public event read. `offline` means the slug is valid but
 * the event is not publicly visible; missing slugs raise PublicEventNotFound.
 */
export type PublicEventResult =
  { state: "online"; snapshot: PublicEventSnapshot } | { state: "offline" };
