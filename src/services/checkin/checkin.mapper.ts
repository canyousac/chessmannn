// Phase 6.0 Sprint 1 — raw Supabase rows → attendance domain rows.
//
// Kept out of checkin.functions.ts because server-function modules must stay
// thin wrappers (module scope is split away at build time).

import { isPresent, type AttendanceRow, type CheckInMethod } from "@/lib/checkin/attendance";
import type {
  RegistrationJson,
  RegistrationStatus,
} from "@/services/registration/registration.types";

export interface RawCheckInRow {
  id: string;
  player_id: string | null;
  full_name: string;
  registration_number: string | null;
  email: string | null;
  phone: string | null;
  rating: number | null;
  external_id: string | null;
  status: RegistrationStatus;
  answers: Record<string, RegistrationJson> | null;
  registration_payments?: { status: string }[] | { status: string } | null;
  registration_checkins?: RawCheckIn[] | RawCheckIn | null;
}

interface RawCheckIn {
  checked_in: boolean;
  checked_in_at: string | null;
  checked_in_by: string | null;
  method: string | null;
}

const METHODS: readonly string[] = ["manual", "qr", "kiosk", "import"];

function first<T>(value: T[] | T | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function answerText(
  answers: Record<string, RegistrationJson> | null | undefined,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = answers?.[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

export function toAttendanceRow(raw: RawCheckInRow): AttendanceRow {
  const checkin = first(raw.registration_checkins);
  const method = checkin?.method;

  return {
    registration_id: raw.id,
    player_id: raw.player_id,
    full_name: raw.full_name,
    registration_number: raw.registration_number,
    parent_name: answerText(raw.answers, [
      "parent_name",
      "parentName",
      "guardian_name",
      "guardianName",
      "parent",
      "guardian",
    ]),
    email: raw.email,
    phone: raw.phone,
    fide_id: answerText(raw.answers, ["fide_id", "fideId", "fide"]) ?? raw.external_id,
    rating: raw.rating,
    section: answerText(raw.answers, ["section"]),
    category: answerText(raw.answers, ["category", "age_category"]),
    status: raw.status,
    payment_status: first(raw.registration_payments)?.status ?? null,
    checked_in: isPresent(checkin),
    checked_in_at: checkin?.checked_in_at ?? null,
    checked_in_by: checkin?.checked_in_by ?? null,
    method:
      typeof method === "string" && METHODS.includes(method) ? (method as CheckInMethod) : null,
  };
}

export function toAttendanceRows(rows: readonly RawCheckInRow[]): AttendanceRow[] {
  return rows.map(toAttendanceRow);
}
