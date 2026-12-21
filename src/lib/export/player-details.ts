import type { RegistrationJson } from "@/services/registration/registration.types";

export interface CollectedPlayer {
  name: string;
  rating?: number | null;
  gender?: string | null;
  dob?: string | null;
  phone?: string | null;
  email?: string | null;
  federation?: string | null;
  external_id?: string | null;
  club_name?: string | null;
}

export interface CollectedRegistration {
  form_id: string | null;
  answers: Record<string, RegistrationJson> | null;
}

export interface CollectedField {
  form_id: string;
  field_key: string;
  label: string;
  field_type: string;
  config?: Record<string, RegistrationJson>;
}

export interface PlayerDetailsSheet {
  name: string;
  headers: string[];
  rows: (string | number | boolean)[][];
}

const MANUAL_FIELDS = [
  ["rating", "Rating"],
  ["gender", "Gender"],
  ["dob", "Date of birth"],
  ["phone", "Phone"],
  ["email", "Email"],
  ["federation", "Federation"],
  ["external_id", "External ID"],
  ["club_name", "Club"],
] as const;

function answered(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.some(answered);
  return true;
}

function canonicalKey(key: string): string {
  if (key === "full_name") return "name";
  if (key === "fide_id") return "external_id";
  if (key === "club") return "club_name";
  return key;
}

function displayAnswer(value: RegistrationJson, field: CollectedField): string | number | boolean {
  const options = field.config?.options;
  const labelOf = (item: RegistrationJson): string => {
    if (Array.isArray(options)) {
      for (const option of options) {
        if (option && typeof option === "object" && !Array.isArray(option)) {
          if (option.value === item && typeof option.label === "string") return option.label;
        }
      }
    }
    return typeof item === "object" ? JSON.stringify(item) : String(item);
  };
  if (Array.isArray(value)) return value.filter(answered).map(labelOf).join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return value;
  return labelOf(value);
}

/** A union of answered fields only: no roster metadata or empty defaults. */
export function buildPlayerDetailsSheet(
  name: string,
  players: readonly {
    player: CollectedPlayer;
    registrations?: readonly CollectedRegistration[];
  }[],
  fields: readonly CollectedField[],
): PlayerDetailsSheet {
  const columns = new Map<string, string>([["name", "Name"]]);
  const records = players.map(({ player, registrations }) => {
    const record = new Map<string, string | number | boolean>([["name", player.name]]);
    for (const [key, label] of MANUAL_FIELDS) {
      const value = player[key];
      // An unrated player's automatic zero is not a collected rating.
      if (!answered(value) || (key === "rating" && value === 0)) continue;
      columns.set(key, columns.get(key) ?? label);
      record.set(key, value ?? "");
    }
    for (const registration of registrations ?? []) {
      for (const field of fields) {
        if (field.form_id !== registration.form_id || field.field_type === "section_header")
          continue;
        const value = registration.answers?.[field.field_key];
        if (value == null || !answered(value)) continue;
        const key = canonicalKey(field.field_key);
        columns.set(key, field.label);
        record.set(key, displayAnswer(value, field));
      }
    }
    return record;
  });
  return {
    name,
    headers: [...columns.values()],
    rows: records.map((record) => [...columns.keys()].map((key) => record.get(key) ?? "")),
  };
}

export function playerDetailsFilename(name: string): string {
  const safe = name
    .replace(/[<>:"/\\|?*]/g, "-")
    .split("")
    .map((character) => (character.charCodeAt(0) < 32 ? "-" : character))
    .join("")
    .trim()
    .replace(/[. ]+$/, "");
  return `${safe || "Players"}.xlsx`;
}
