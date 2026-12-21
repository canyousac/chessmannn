// Minimal hand-authored types for tables/RPCs used by the app in the
// current phase. Extend as new phases introduce more tables.
// Full generated types can replace this file later without API changes.

export type OrgKind = "club" | "school" | "federation" | "academy" | "other";
export type OrgRole = "owner" | "admin" | "member";
export type AppRole = "admin" | "organizer" | "viewer";
export type PlayerType = "generic" | "fide" | "cfc";

export interface Database {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          kind: OrgKind;
          owner_id: string;
          logo_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          kind?: OrgKind;
          owner_id: string;
          logo_url?: string | null;
        };
        Update: Partial<{ name: string; kind: OrgKind; logo_url: string | null }>;
      };
      organization_members: {
        Row: {
          organization_id: string;
          user_id: string;
          role: OrgRole;
          created_at: string;
        };
        Insert: { organization_id: string; user_id: string; role?: OrgRole };
        Update: Partial<{ role: OrgRole }>;
      };
      clubs: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          description: string | null;
          logo_url: string | null;
          owner_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          description?: string | null;
          logo_url?: string | null;
          owner_id?: string | null;
          created_by?: string | null;
        };
        Update: Partial<{ name: string; description: string | null; logo_url: string | null }>;
      };
      club_members: {
        Row: { club_id: string; player_id: string; added_at: string };
        Insert: { club_id: string; player_id: string };
        Update: Partial<{ club_id: string; player_id: string }>;
      };
      players: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          rating: number;
          gender: string | null;
          dob: string | null;
          phone: string | null;
          email: string | null;
          federation: string | null;
          club_id: string | null;
          player_type: PlayerType;
          external_id: string | null;
          avatar_slug: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          rating?: number;
          gender?: string | null;
          dob?: string | null;
          phone?: string | null;
          email?: string | null;
          federation?: string | null;
          club_id?: string | null;
          player_type?: PlayerType;
          external_id?: string | null;
          avatar_slug?: string | null;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["players"]["Insert"], "organization_id">>;
      };
      profiles: {
        Row: { id: string; display_name: string | null; created_at: string };
        Insert: { id: string; display_name?: string | null };
        Update: Partial<{ display_name: string | null }>;
      };
    };
    Functions: {
      bootstrap_default_org: {
        Args: { _name?: string | null };
        Returns: { organization_id: string; name: string; kind: OrgKind; role: OrgRole }[];
      };
    };
    Enums: {
      org_kind: OrgKind;
      org_role: OrgRole;
      app_role: AppRole;
      player_type: PlayerType;
    };
  };
}
