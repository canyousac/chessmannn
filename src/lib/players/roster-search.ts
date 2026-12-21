// Canonical client-side roster matching for the tournament-scoped Players view.
//
// The tournament roster is already fetched (and authorized) server-side for one
// tournament, so filtering it here can never widen scope beyond that roster.
// Organization-wide search stays on the Players page's server-side `listPlayers`.

export interface RosterSearchable {
  registration_number?: string | null;
  player: {
    name: string;
    federation?: string | null;
    external_id?: string | null;
    phone?: string | null;
  };
}

function norm(value: string | null | undefined): string {
  return (value ?? "").toLowerCase();
}

/** Digits-only form, so "+91 98765" matches a stored "9876543210". */
function digits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D+/g, "");
}

export function matchesRosterSearch(row: RosterSearchable, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (query === "") return true;

  const fields = [
    norm(row.player.name),
    norm(row.registration_number),
    norm(row.player.external_id),
    norm(row.player.federation),
    norm(row.player.phone),
  ];
  if (fields.some((f) => f !== "" && f.includes(query))) return true;

  const queryDigits = digits(query);
  if (queryDigits.length >= 3) {
    const phone = digits(row.player.phone);
    if (phone !== "" && phone.includes(queryDigits)) return true;
  }
  return false;
}

export function filterRoster<T extends RosterSearchable>(rows: readonly T[], query: string): T[] {
  return rows.filter((row) => matchesRosterSearch(row, query));
}
