// Organizer Entries view model for event-level registrations.
//
// Internally an event submission is one parent registration (owns payment and
// event-level answers) plus one tournament entry per selected tournament. The
// organizer sees only the tournament entries; the parent is represented
// implicitly. A parent with no entries (legacy / zero selections) still shows
// on its own so nothing disappears. Pure presentation — no data is changed.

export interface EntrySourceRow {
  id: string;
  form_id: string;
  parent_registration_id: string | null;
  tournament_name: string | null;
}

export type EntryViewRow<T extends EntrySourceRow> = T & {
  /** Parent event registration, when this row is a tournament entry. */
  parent: T | null;
};

export function eventEntryRows<T extends EntrySourceRow>(
  rows: readonly T[],
  formId: string,
): EntryViewRow<T>[] {
  const parents = rows.filter(
    (row) => row.form_id === formId && row.parent_registration_id === null,
  );
  const parentById = new Map(parents.map((row) => [row.id, row]));
  const childrenByParent = new Map<string, T[]>();
  for (const row of rows) {
    if (row.parent_registration_id && parentById.has(row.parent_registration_id)) {
      const list = childrenByParent.get(row.parent_registration_id) ?? [];
      list.push(row);
      childrenByParent.set(row.parent_registration_id, list);
    }
  }
  const out: EntryViewRow<T>[] = [];
  for (const parent of parents) {
    const children = childrenByParent.get(parent.id);
    if (children && children.length > 0) {
      for (const child of children) out.push({ ...child, parent });
    } else {
      out.push({ ...parent, parent: null });
    }
  }
  // Standalone rows filed directly under this form that are children of other
  // parents are already covered; keep any non-event rows of this form too.
  for (const row of rows) {
    if (
      row.form_id === formId &&
      row.parent_registration_id !== null &&
      !parentById.has(row.parent_registration_id)
    ) {
      out.push({ ...row, parent: null });
    }
  }
  return out;
}

/** The payment shown for an entry: its own if any, else the parent's. */
export function resolveEntryPaymentId(
  own: string | null,
  parent: { payment_id: string | null } | null,
): string | null {
  return own ?? parent?.payment_id ?? null;
}

export interface EntryCountRow extends EntrySourceRow {
  status: string;
}

export interface EntryCounts {
  /** Displayed tournament-entry rows (parent event registrations excluded). */
  total: number;
  /** Displayed rows still awaiting organizer review. */
  pending: number;
}

/**
 * Counts for the Entries tab and summary, derived from exactly the same rows
 * the Entries table displays so the numbers can never disagree with the list.
 */
export function eventEntryCounts<T extends EntryCountRow>(
  rows: readonly T[],
  formId: string,
): EntryCounts {
  const view = eventEntryRows(rows, formId);
  return {
    total: view.length,
    pending: view.filter((row) => row.status === "pending" || row.status === "payment_pending")
      .length,
  };
}

export interface SignupCountRow {
  id: string;
  form_id: string;
  parent_registration_id: string | null;
  status: string;
}

const isAwaitingReview = (status: string) => status === "pending" || status === "payment_pending";

/**
 * Sign-ups per form for the Registrations list. One submission counts once:
 * an event submission (parent registration + one entry per selected
 * tournament) is a single sign-up, however many tournaments it selected.
 * A submission is "awaiting review" when any displayed entry is, using the
 * same rows the Entries page displays (entries if present, else the parent).
 */
export function formSignupCounts<T extends SignupCountRow>(
  rows: readonly T[],
): Map<string, { total: number; pending: number }> {
  const groups = new Map<string, { formId: string; parent: T | null; children: T[] }>();
  for (const row of rows) {
    const key = row.parent_registration_id ?? row.id;
    const group = groups.get(key) ?? { formId: row.form_id, parent: null, children: [] };
    if (row.parent_registration_id) group.children.push(row);
    else {
      group.parent = row;
      group.formId = row.form_id;
    }
    groups.set(key, group);
  }
  const out = new Map<string, { total: number; pending: number }>();
  for (const group of groups.values()) {
    const shown = group.children.length > 0 ? group.children : group.parent ? [group.parent] : [];
    if (shown.length === 0) continue;
    const entry = out.get(group.formId) ?? { total: 0, pending: 0 };
    entry.total += 1;
    if (shown.some((row) => isAwaitingReview(row.status))) entry.pending += 1;
    out.set(group.formId, entry);
  }
  return out;
}
