import type { PlayerType } from "@/integrations/supabase/types";

export interface Club {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  logo_url: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClubSummary extends Club {
  player_count: number;
}

/** Lightweight player projection used by list detail + enrollment surfaces. */
export interface PlayerSummary {
  id: string;
  name: string;
  rating: number;
  federation: string | null;
  club_id: string | null;
  club_name: string | null;
  player_type: PlayerType;
  /** Assigned avatar slug, so club surfaces render the same avatar as Tournament → Players. */
  avatar_slug?: string | null;
}

export interface PagedPlayers {
  rows: PlayerSummary[];
  total: number;
  limit: number;
  offset: number;
}

export type EnrollmentSourceKind = "all" | "club" | "previous_tournament";

export type EnrollmentFilterMode = "all" | "enrolled" | "not_enrolled";

export interface EnrollmentFilters {
  search?: string;
  clubId?: string | null;
  federation?: string | null;
  ratingMin?: number | null;
  ratingMax?: number | null;
  playerType?: PlayerType | null;
  enrollment?: EnrollmentFilterMode;
}

/** Persisted memory of the organizer's last used enrollment source. */
export interface LastEnrollmentSource {
  kind: EnrollmentSourceKind;
  id: string | null;
  label: string | null;
}
