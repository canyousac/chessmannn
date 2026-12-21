import type { Player } from "@/services/player/players.functions";
import type { PlayerImportRow } from "@/services/player/players.schema";

const HEADERS = [
  "name",
  "rating",
  "type",
  "external_id",
  "gender",
  "dob",
  "phone",
  "email",
  "federation",
  "club",
] as const;

/** Minimal RFC-4180-ish CSV parser: quoted fields, doubled quotes, CRLF/LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    if (row.some((v) => v !== "")) rows.push(row);
  }
  return rows;
}

export interface ParsedImport {
  valid: PlayerImportRow[];
  errors: { line: number; message: string }[];
}

/** Case/whitespace-insensitive club key used to reuse existing clubs. */
export function clubKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Distinct club names referenced by an import batch, in first-seen order. */
export function distinctClubNames(rows: Pick<PlayerImportRow, "club_name">[]): string[] {
  const seen = new Map<string, string>();
  for (const r of rows) {
    const raw = r.club_name?.trim();
    if (!raw) continue;
    const key = clubKey(raw);
    if (!seen.has(key)) seen.set(key, raw.replace(/\s+/g, " ").trim());
  }
  return Array.from(seen.values());
}

/**
 * Parses the roster CSV. The `club` column is carried through as a name;
 * the server resolves it to an existing club or creates one (org-scoped).
 */
export function importPlayersCsv(text: string): ParsedImport {
  const rows = parseCsv(text);
  if (rows.length === 0) return { valid: [], errors: [{ line: 0, message: "Empty file" }] };

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idxOf = (name: string) => header.indexOf(name);
  const nameIdx = idxOf("name");
  if (nameIdx < 0) {
    return { valid: [], errors: [{ line: 1, message: "Missing required column: name" }] };
  }

  const valid: PlayerImportRow[] = [];
  const errors: ParsedImport["errors"] = [];

  for (let i = 1; i < rows.length; i++) {
    const line = i + 1;
    const r = rows[i];
    const get = (col: string) => {
      const j = idxOf(col);
      return j >= 0 ? (r[j] ?? "").trim() : "";
    };
    const name = get("name");
    if (!name) {
      errors.push({ line, message: "name is required" });
      continue;
    }
    const ratingStr = get("rating");
    const rating = ratingStr === "" ? 0 : Number.parseInt(ratingStr, 10);
    if (Number.isNaN(rating)) {
      errors.push({ line, message: `rating "${ratingStr}" is not a number` });
      continue;
    }
    const typeStr = (get("type") || "generic").toLowerCase();
    if (!["generic", "fide", "cfc"].includes(typeStr)) {
      errors.push({ line, message: `type "${typeStr}" must be generic|fide|cfc` });
      continue;
    }
    const clubName = get("club");

    valid.push({
      name,
      rating,
      player_type: typeStr as PlayerImportRow["player_type"],
      external_id: get("external_id") || null,
      gender: get("gender") || null,
      dob: get("dob") || null,
      phone: get("phone") || null,
      email: get("email") || null,
      federation: get("federation") || null,
      club_id: null,
      club_name: clubName || null,
    });
  }
  return { valid, errors };
}

function escapeCsv(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportPlayersCsv(players: Player[]): string {
  const lines: string[] = [HEADERS.join(",")];
  for (const p of players) {
    lines.push(
      [
        p.name,
        p.rating,
        p.player_type,
        p.external_id ?? "",
        p.gender ?? "",
        p.dob ?? "",
        p.phone ?? "",
        p.email ?? "",
        p.federation ?? "",
        p.club_name ?? "",
      ]
        .map(escapeCsv)
        .join(","),
    );
  }
  return lines.join("\n");
}
